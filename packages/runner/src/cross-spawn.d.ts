declare module 'cross-spawn' {
  const spawnPortable: typeof import('node:child_process').spawn;
  export default spawnPortable;
}
