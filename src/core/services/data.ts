import {
  DataTypes,
  type Model,
  Op,
  Sequelize,
  type Transaction,
  type WhereOptions,
} from 'sequelize';
import { CONFIG } from '@/config';
import { logger } from '@/core/services/logger';
import type {
  DatabaseEntry,
  DataProject,
  DataRelease,
  DataReleaseConfig,
  DataReleaseConfigInternal,
  DataReleaseInternal,
  DataReview,
} from '@/core/typings/Data';
import { DEFAULT_PROVIDER, type ProviderType } from '@/core/typings/Provider';
import type { ReleaseDeploymentInfo } from '@/release/typings/ReleaseDeploymentInfo';

/** Data created before GitHub support has no provider: it is GitLab. */
type WithOptionalProvider<T extends { provider: ProviderType }> = Omit<
  T,
  'provider'
> & { provider?: ProviderType };

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const CLEAN_INTERVAL_MS = DAY_IN_MS;
const LIFESPAN_WITHOUT_UPDATE_MS = 15 * DAY_IN_MS;

export const sequelize = new Sequelize({
  database: CONFIG.postgres.databaseName,
  dialect: 'postgres',
  host: CONFIG.postgres.host,
  logging: (msg) => logger.debug(`[Sequelize] ${msg}`),
  password: CONFIG.postgres.password,
  pool: CONFIG.postgres.pool,
  port: CONFIG.postgres.port,
  username: CONFIG.postgres.username,
});

/**
 * GitHub repository ids need a BIGINT, which the driver returns as a string.
 * They stay far below Number.MAX_SAFE_INTEGER, so they are read as numbers.
 */
const PROJECT_ID_ATTRIBUTE = {
  type: DataTypes.BIGINT,
  allowNull: false,
  get(this: Model): number {
    return Number(this.getDataValue('projectId'));
  },
};

/**
 * Stored as `repoProvider`, nullable with a default so that rows written before
 * GitHub support read back as GitLab (docs/adr/0003). Every insert sets it.
 */
const PROVIDER_ATTRIBUTE = {
  type: DataTypes.STRING,
  allowNull: true,
  defaultValue: DEFAULT_PROVIDER,
  field: 'repoProvider',
};

/** `owner/name` of a GitHub repository: refreshed from webhooks, not a key. */
const REPO_SLUG_ATTRIBUTE = { type: DataTypes.STRING, allowNull: true };

const Project = sequelize.define<Model<DataProject>>('Project', {
  channelId: { type: DataTypes.STRING, allowNull: false },
  projectId: PROJECT_ID_ATTRIBUTE,
  provider: PROVIDER_ATTRIBUTE,
  repoSlug: REPO_SLUG_ATTRIBUTE,
});

const Release = sequelize.define<Model<DataReleaseInternal>>('Release', {
  description: { type: DataTypes.TEXT, allowNull: true }, // TODO change this when possible
  failedDeployments: { type: DataTypes.TEXT, allowNull: false },
  projectId: PROJECT_ID_ATTRIBUTE,
  provider: PROVIDER_ATTRIBUTE,
  slackAuthor: { type: DataTypes.TEXT, allowNull: false },
  startedDeployments: { type: DataTypes.TEXT, allowNull: false },
  state: { type: DataTypes.STRING, allowNull: false },
  successfulDeployments: { type: DataTypes.TEXT, allowNull: false },
  tagName: { type: DataTypes.STRING, allowNull: false },
  ts: { type: DataTypes.STRING, allowNull: true },
});

/**
 * A row means that the release configuration file was imported. The import
 * must run one time only: an empty `ReleaseConfigs` table does not tell an
 * installation that never imported from one whose users removed everything.
 * The table goes away with the import, in the version that drops the file.
 */
const ReleaseConfigImport = sequelize.define<Model<{ source: string }>>(
  'ReleaseConfigImport',
  { source: { type: DataTypes.STRING, allowNull: false } },
);

/**
 * One row per project. GitLab and GitHub ids collide, so the provider is part
 * of the unique key.
 */
const ReleaseConfig = sequelize.define<Model<DataReleaseConfigInternal>>(
  'ReleaseConfig',
  {
    createdBy: { type: DataTypes.STRING, allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true },
    hasReleasePipeline: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    notificationChannelIds: { type: DataTypes.TEXT, allowNull: false },
    projectId: PROJECT_ID_ATTRIBUTE,
    projectPath: { type: DataTypes.STRING, allowNull: true },
    provider: {
      type: DataTypes.STRING,
      allowNull: false,
      field: 'repoProvider',
    },
    releaseChannelId: { type: DataTypes.STRING, allowNull: false },
    releaseManager: { type: DataTypes.STRING, allowNull: false },
    releaseTagManager: { type: DataTypes.STRING, allowNull: true },
    updatedBy: { type: DataTypes.STRING, allowNull: false },
  },
  {
    indexes: [
      {
        name: 'ReleaseConfigs_repoProvider_projectId_key',
        unique: true,
        fields: ['repoProvider', 'projectId'],
      },
    ],
  },
);

const Review = sequelize.define<Model<DataReview>>('Review', {
  channelId: { type: DataTypes.STRING, allowNull: false },
  mergeRequestIid: { type: DataTypes.INTEGER, allowNull: false },
  projectId: PROJECT_ID_ATTRIBUTE,
  provider: PROVIDER_ATTRIBUTE,
  repoSlug: REPO_SLUG_ATTRIBUTE,
  ts: { type: DataTypes.STRING, allowNull: false },
});

export async function cleanOldEntries(): Promise<void> {
  const cleanedReviewsCount = await Review.destroy({
    where: {
      updatedAt: {
        [Op.lt]: new Date(Date.now() - LIFESPAN_WITHOUT_UPDATE_MS),
      },
    } as any, // Typing issue in sequelize
  });
  logger.info(`Cleaned ${cleanedReviewsCount} reviews.`);

  const cleanedReleasesCount = await Release.destroy({
    where: {
      updatedAt: {
        [Op.lt]: new Date(Date.now() - LIFESPAN_WITHOUT_UPDATE_MS),
      },
    } as any, // Typing issue in sequelize
  });
  logger.info(`Cleaned ${cleanedReleasesCount} releases.`);
}

export async function cleanReleases(
  filter: WhereOptions<DataReleaseInternal>,
): Promise<void> {
  await Release.destroy({ where: filter });
}

let cleanupInterval: ReturnType<typeof setInterval> | undefined;

export async function connectToDatabase(): Promise<void> {
  await sequelize.authenticate();
  if (process.env.NODE_ENV === 'production') {
    const { runMigrations } = await import('./migrator');
    await runMigrations();
  } else {
    await sequelize.sync({ alter: true });
  }
  await cleanOldEntries();
  cleanupInterval = setInterval(cleanOldEntries, CLEAN_INTERVAL_MS);
}

export async function disconnectFromDatabase(): Promise<void> {
  if (cleanupInterval !== undefined) {
    clearInterval(cleanupInterval);
    cleanupInterval = undefined;
  }
  await sequelize.close();
}

export async function checkDatabaseConnection(): Promise<void> {
  await sequelize.authenticate();
}

export async function addProjectToChannel({
  channelId,
  projectId,
  provider = DEFAULT_PROVIDER,
  repoSlug,
}: WithOptionalProvider<DataProject>): Promise<void> {
  await Project.findOrCreate({
    where: { channelId, projectId, provider },
    defaults: { channelId, projectId, provider, repoSlug },
  });
}

export async function addReviewToChannel(
  {
    channelId,
    mergeRequestIid,
    projectId,
    provider = DEFAULT_PROVIDER,
    repoSlug,
    ts,
  }: WithOptionalProvider<DataReview>,
  transaction?: Transaction,
): Promise<void> {
  const review = await Review.findOne({
    where: { channelId, mergeRequestIid, projectId, provider },
    transaction,
  });

  if (review !== null) {
    await review.update({ ts }, { transaction });
  } else {
    await Review.create(
      {
        channelId,
        mergeRequestIid,
        projectId,
        provider,
        repoSlug,
        ts,
      },
      { transaction },
    );
  }
}

/**
 * Renamed or transferred repositories keep their id, so their rows keep
 * matching: the next webhook stores the new slug.
 */
export async function refreshRepoSlug(
  projectId: number,
  provider: ProviderType,
  repoSlug: string,
): Promise<void> {
  const where = {
    projectId,
    provider,
    [Op.or]: [{ repoSlug: null }, { repoSlug: { [Op.ne]: repoSlug } }],
  };
  await Promise.all([
    Project.update({ repoSlug }, { where }),
    Review.update({ repoSlug }, { where }),
  ]);
}

export async function createRelease(
  release: DataRelease,
): Promise<DataRelease> {
  const [releaseModel] = await Release.findOrCreate({
    where: {
      projectId: release.projectId,
      provider: release.provider ?? DEFAULT_PROVIDER,
      tagName: release.tagName,
      description: release.description,
      state: release.state,
      failedDeployments: JSON.stringify(release.failedDeployments),
      slackAuthor: JSON.stringify(release.slackAuthor),
      startedDeployments: JSON.stringify(release.startedDeployments),
      successfulDeployments: JSON.stringify(release.successfulDeployments),
    },
  });
  return formatRelease(releaseModel);
}

export async function createReleaseConfig(
  releaseConfig: DataReleaseConfig,
  transaction?: Transaction,
): Promise<void> {
  await ReleaseConfig.create(
    {
      ...releaseConfig,
      notificationChannelIds: JSON.stringify(
        releaseConfig.notificationChannelIds,
      ),
    },
    { transaction },
  );
}

export async function hasReleaseConfigImport(
  transaction?: Transaction,
): Promise<boolean> {
  return (await ReleaseConfigImport.count({ transaction })) > 0;
}

export async function recordReleaseConfigImport(
  source: string,
  transaction?: Transaction,
): Promise<void> {
  await ReleaseConfigImport.create({ source }, { transaction });
}

export async function getReleaseConfig(
  projectId: number,
  provider: ProviderType,
  transaction?: Transaction,
): Promise<DataReleaseConfig | undefined> {
  const releaseConfigModel = await ReleaseConfig.findOne({
    where: { projectId, provider },
    transaction,
  });
  if (!releaseConfigModel) {
    return undefined;
  }
  return formatReleaseConfig(releaseConfigModel);
}

export async function getReleaseConfigs(): Promise<DataReleaseConfig[]> {
  return formatReadableReleaseConfigs(await ReleaseConfig.findAll());
}

export async function getReleaseConfigsByChannelId(
  releaseChannelId: string,
): Promise<DataReleaseConfig[]> {
  return formatReadableReleaseConfigs(
    await ReleaseConfig.findAll({ where: { releaseChannelId } }),
  );
}

export async function updateReleaseConfig(
  projectId: number,
  provider: ProviderType,
  {
    notificationChannelIds,
    ...changes
  }: Partial<Omit<DataReleaseConfig, 'createdBy' | 'projectId' | 'provider'>>,
): Promise<void> {
  const releaseConfigModel = await ReleaseConfig.findOne({
    where: { projectId, provider },
  });
  if (releaseConfigModel === null) {
    throw new Error(
      `Unable to find release config for ${provider} project ${projectId}`,
    );
  }
  // Sequelize writes NULL for a key that is present with an undefined value.
  const givenChanges = Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  );
  await releaseConfigModel.update({
    ...givenChanges,
    ...(notificationChannelIds !== undefined && {
      notificationChannelIds: JSON.stringify(notificationChannelIds),
    }),
  });
}

export async function removeReleaseConfig(
  projectId: number,
  provider: ProviderType,
): Promise<void> {
  await ReleaseConfig.destroy({ where: { projectId, provider } });
}

export async function getProjectRelease(
  projectId: number,
  tagName: string,
  provider: ProviderType = DEFAULT_PROVIDER,
): Promise<DataRelease | undefined> {
  const releaseModel = await Release.findOne({
    where: { projectId, provider, tagName },
  });
  if (!releaseModel) {
    return undefined;
  }
  return formatRelease(releaseModel);
}

export async function getProjectReleases(
  projectId: number,
  provider: ProviderType = DEFAULT_PROVIDER,
): Promise<DataRelease[]> {
  return (
    await Release.findAll({
      where: { projectId, provider },
    })
  ).map(formatRelease);
}

export async function getProjectsByChannelId(
  channelId: string,
): Promise<DataProject[]> {
  const projects = await Project.findAll({
    where: { channelId },
  });
  return projects.map(toJSON);
}

export async function getReleases(
  filter?: WhereOptions<DataReleaseInternal>,
): Promise<DataRelease[]> {
  return (
    await Release.findAll({ order: [['createdAt', 'DESC']], where: filter })
  ).map(formatRelease);
}

export async function getReviewsByChannelId(
  channelId: string,
): Promise<DataReview[]> {
  const reviews = await Review.findAll({
    where: { channelId },
  });
  return reviews.map(toJSON);
}

export async function getReviewsByMergeRequestIid(
  projectId: number,
  mergeRequestIid: number,
  provider: ProviderType,
  transaction?: Transaction,
): Promise<DataReview[]> {
  const reviews = await Review.findAll({
    where: { mergeRequestIid, projectId, provider },
    transaction,
  });
  return reviews.map(toJSON);
}

/** Postpones the cleaning of the reviews of an active merge request. */
export async function touchReviewsByMergeRequestIid(
  projectId: number,
  mergeRequestIid: number,
  provider: ProviderType,
): Promise<void> {
  // Sequelize skips an update that only sets updatedAt.
  await Review.update(
    { mergeRequestIid },
    { where: { mergeRequestIid, projectId, provider } },
  );
}

export async function getChannelsByProjectId(
  projectId: number,
  provider: ProviderType,
  transaction?: Transaction,
): Promise<DataProject[]> {
  const projects = await Project.findAll({
    where: { projectId, provider },
    transaction,
  });
  return projects.map(toJSON);
}

export async function countChannelsByProjectId(
  projectId: number,
  provider: ProviderType,
): Promise<number> {
  return Project.count({
    where: { projectId, provider },
  });
}

export async function hasRelease(
  projectId: number,
  tagName: string,
  provider: ProviderType = DEFAULT_PROVIDER,
): Promise<boolean> {
  return (await getProjectRelease(projectId, tagName, provider)) !== undefined;
}

export async function removeProjectFromChannel(
  projectId: number,
  channelId: string,
  provider: ProviderType,
) {
  await Project.destroy({
    where: { channelId, projectId, provider },
  });
}

export async function removeRelease(
  projectId: number,
  tagName: string,
  provider: ProviderType = DEFAULT_PROVIDER,
): Promise<void> {
  await Release.destroy({
    where: { projectId, provider, tagName },
  });
}

export async function removeReview(
  ts: string,
  transaction?: Transaction,
): Promise<void> {
  await Review.destroy({
    where: { ts },
    transaction,
  });
}

export async function removeReviewsByMergeRequestIid(
  projectId: number,
  mergeRequestIid: number,
  provider: ProviderType,
  transaction?: Transaction,
): Promise<void> {
  await Review.destroy({
    where: { mergeRequestIid, projectId, provider },
    transaction,
  });
}

/**
 * Runs `task` in a transaction holding a Postgres advisory lock on `key`, so
 * Homer instances sharing the database run tasks of the same key one after
 * another. Queries of the task must use the transaction: on another
 * connection, they could wait for rows the transaction holds.
 */
export async function withAdvisoryLock<T>(
  key: string,
  task: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  return sequelize.transaction(async (transaction) => {
    await sequelize.query(
      'SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))',
      { replacements: { key }, transaction },
    );
    return task(transaction);
  });
}

export async function updateRelease(
  projectId: number,
  tagName: string,
  updatedReleaseDataGetter: (release: DataRelease) => Partial<DataRelease>,
  provider: ProviderType = DEFAULT_PROVIDER,
): Promise<DataRelease> {
  // The transaction prevents race conditions when multiple calls to updateRelease are made at the
  // same time.
  return sequelize.transaction(async (transaction) => {
    const releaseModel = await Release.findOne({
      where: { projectId, provider, tagName },
      lock: transaction.LOCK.UPDATE,
      transaction,
    });

    if (releaseModel === null) {
      throw new Error(`Unable to find release ${tagName}`);
    }
    const release = formatRelease(releaseModel);
    const updatedReleaseData = updatedReleaseDataGetter(release);

    return formatRelease(
      await releaseModel.update(
        {
          ...release,
          ...updatedReleaseData,
          failedDeployments: JSON.stringify(
            updatedReleaseData.failedDeployments ?? release.failedDeployments,
          ),
          startedDeployments: JSON.stringify(
            updatedReleaseData.startedDeployments ?? release.startedDeployments,
          ),
          slackAuthor: JSON.stringify(
            updatedReleaseData.slackAuthor ?? release.slackAuthor,
          ),
          successfulDeployments: JSON.stringify(
            updatedReleaseData.successfulDeployments ??
              release.successfulDeployments,
          ),
        },
        { transaction },
      ),
    );
  });
}

function formatRelease(releaseModel: Model<DataReleaseInternal>): DataRelease {
  const internalRelease = toJSON(releaseModel);

  return {
    ...internalRelease,
    failedDeployments: getReleaseDeployments(internalRelease.failedDeployments),
    slackAuthor: JSON.parse(internalRelease.slackAuthor),
    startedDeployments: getReleaseDeployments(
      internalRelease.startedDeployments,
    ),
    successfulDeployments: getReleaseDeployments(
      internalRelease.successfulDeployments,
    ),
  };
}

/** One row that cannot be read must not hide the release configurations of the other projects. */
function formatReadableReleaseConfigs(
  releaseConfigModels: Model<DataReleaseConfigInternal>[],
): DataReleaseConfig[] {
  return releaseConfigModels.flatMap((releaseConfigModel) => {
    try {
      return [formatReleaseConfig(releaseConfigModel)];
    } catch (error) {
      const { projectId, provider } = toJSON(releaseConfigModel);
      logger.error(
        error,
        `Cannot read the release configuration of ${provider} project ${projectId}.`,
      );
      return [];
    }
  });
}

function formatReleaseConfig(
  releaseConfigModel: Model<DataReleaseConfigInternal>,
): DataReleaseConfig {
  const { notificationChannelIds, ...releaseConfig } =
    toJSON(releaseConfigModel);

  return {
    ...releaseConfig,
    notificationChannelIds: JSON.parse(notificationChannelIds),
  };
}

function toJSON<DataType extends object>(
  model: Model<DataType>,
): DatabaseEntry<DataType> {
  return model.toJSON();
}

function getReleaseDeployments(
  dbTextValue: string | null,
): ReleaseDeploymentInfo[] {
  if (!dbTextValue) {
    return [];
  }

  try {
    const parsedValue = JSON.parse(dbTextValue);

    if (!Array.isArray(parsedValue) || parsedValue.length === 0) {
      return [];
    }

    const firstElement = parsedValue[0];

    if (typeof firstElement === 'string') {
      // --- OLD FORMAT: ["staging", "production"] ---
      // Transform it on the fly into the new structure
      return parsedValue.map((env: string) => ({
        environment: env,
        date: undefined,
      }));
    } else if (typeof firstElement === 'object' && firstElement !== null) {
      // --- NEW FORMAT: [{"environment": "staging", ...}] ---
      return parsedValue as ReleaseDeploymentInfo[];
    }

    return [];
  } catch (error) {
    logger.error(
      `Failed to parse deployment JSON from TEXT column: ${dbTextValue} ${error}`,
    );
    return [];
  }
}
