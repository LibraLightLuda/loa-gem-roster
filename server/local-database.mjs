import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export function localDatabase() {
  const database = new DatabaseSync(':memory:');
  database.exec(readFileSync(new URL('../drizzle/0000_visitor_counts.sql', import.meta.url), 'utf8'));
  return {
    prepare(sql) {
      const statement = database.prepare(sql);
      return {
        bind(...values) {
          return {
            first: () => statement.get(...values),
            all: () => ({ results: statement.all(...values) }),
          };
        },
      };
    },
    batch(statements) {
      database.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.all());
        database.exec('COMMIT');
        return results;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
