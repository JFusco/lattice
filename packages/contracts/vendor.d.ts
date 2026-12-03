declare module 'accessibility-standards' {
  export function resolveContract(id: string): Promise<{ record: unknown; dependencies: unknown[] }>;
}
