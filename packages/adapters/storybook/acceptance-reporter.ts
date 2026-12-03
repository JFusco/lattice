import { resolve } from 'node:path';

type TestEvent = {
  type: string;
  data: {
    name?: string;
    file?: string;
    details?: { type: string };
    counts?: { skipped: number; todo: number };
  };
};

export default async function* (events: AsyncIterable<TestEvent>) {
  const passed = new Map<string, string[]>();
  for await (const { type, data } of events) {
    if (type === 'test:pass' && data.details?.type === 'test' && data.file && data.name && resolve(data.name) !== data.file) {
      const titles = passed.get(data.file) ?? [];
      titles.push(data.name);
      passed.set(data.file, titles);
    }
    if (type === 'test:summary' && !data.file)
      yield JSON.stringify({ files: [...passed], counts: data.counts });
  }
}
