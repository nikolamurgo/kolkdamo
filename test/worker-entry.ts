// The app Worker as the tests run it: the same code, plus the rooms Worker's Durable
// Object, so live sync runs in one process (vitest.config.ts binds ROOMS to it).
export { default } from '../src/worker/index'
export { ListsRoom } from '../src/worker/rooms/ListsRoom'
