const { DataTypes, Model, Op } = jest.requireActual('sequelize');

type EntryValues = Record<string, unknown>;

interface Options {
  where: EntryValues;
}

class EntryMock {
  constructor(public values: EntryValues) {}

  toJSON() {
    return this.values;
  }

  async update(newValues: EntryValues): Promise<EntryMock> {
    this.values = { ...this.values, ...newValues };
    return this;
  }
}

class ModelMock {
  readonly entries: EntryMock[] = [];

  async create(values: EntryValues): Promise<void> {
    this.entries.push(new EntryMock(values));
  }

  async destroy({ where }: Options): Promise<void> {
    // Real Sequelize `destroy` removes every matching row, not just the first.
    for (let index = this.entries.length - 1; index >= 0; index -= 1) {
      const entry = this.entries[index];
      const matches =
        !where ||
        Object.entries(where).every(
          ([key, value]) => entry.values[key] === value,
        );
      if (matches) {
        this.entries.splice(index, 1);
      }
    }
  }

  async drop(): Promise<void> {}

  async count({ where }: Options): Promise<number> {
    return this.entries.filter(
      (entry) =>
        !where ||
        Object.entries(where).every(
          ([key, value]) => entry.values[key] === value,
        ),
    ).length;
  }

  /**
   * Matches plain values only. A condition written with an operator, such as
   * `{ [Op.or]: [...] }`, is ignored, so it keeps every row.
   */
  async findAll({ where }: Partial<Options> = {}): Promise<EntryMock[]> {
    const plainConditions = Object.entries(where ?? {}).filter(
      ([, value]) => value === null || typeof value !== 'object',
    );
    return this.entries.filter((entry) =>
      plainConditions.every(([key, value]) => entry.values[key] === value),
    );
  }

  async findOne({ where }: Options): Promise<EntryMock | null> {
    return (
      this.entries.find(
        (entry) =>
          !where ||
          Object.entries(where).every(
            ([key, value]) => entry.values[key] === value,
          ),
      ) || null
    );
  }

  async findOrCreate({
    defaults,
    where,
  }: Options & { defaults?: EntryValues }): Promise<[EntryMock, boolean]> {
    let entry = await this.findOne({ where });

    if (entry === null) {
      entry = new EntryMock({ ...where, ...defaults });
      this.entries.push(entry);
    }
    return [entry, false];
  }

  /**
   * Symbol keys such as `Op.or` are not matched. Like Sequelize, it skips an
   * update that only sets updatedAt.
   */
  async update(values: EntryValues, { where }: Options): Promise<[number]> {
    if (Object.keys(values).every((key) => key === 'updatedAt')) {
      return [0];
    }
    const entries = this.entries.filter((entry) =>
      Object.entries(where).every(
        ([key, value]) => entry.values[key] === value,
      ),
    );
    entries.forEach((entry) =>
      Object.assign(entry.values, values, { updatedAt: new Date() }),
    );
    return [entries.length];
  }

  async sync() {}
}

class SequelizeMock {
  static models: { [name: string]: ModelMock } = {};

  define(name: string): ModelMock {
    const modelMock = new ModelMock();
    SequelizeMock.models[name] = modelMock;
    return modelMock;
  }

  async authenticate(): Promise<void> {}

  async close(): Promise<void> {}

  getQueryInterface = () => ({
    changeColumn: () => Promise.resolve(),
  });

  sync() {}

  query = jest.fn(async () => []);

  async transaction(callback: (transaction: any) => Promise<any>) {
    return callback({
      LOCK: { UPDATE: 'UPDATE' },
    });
  }
}

async function hasModelEntry(
  modelName: string,
  where: EntryValues,
): Promise<boolean> {
  return !!(await SequelizeMock.models[modelName]?.findOne({ where }));
}

function clearSequelizeMock(): void {
  Object.values(SequelizeMock.models).forEach((model) => {
    model.entries.length = 0;
  });
}

export {
  clearSequelizeMock,
  DataTypes,
  hasModelEntry,
  Model,
  Op,
  SequelizeMock as Sequelize,
};
