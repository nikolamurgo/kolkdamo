// The rooms Worker (kolkdamo-rooms, wrangler.rooms.jsonc). It only hosts the Durable
// Object; the app Worker binds to it and is the only way in. Keeping it apart leaves the
// app Worker without a Durable Object of its own, so branch preview links keep working.
export { ListsRoom } from './ListsRoom'

export default {
  fetch: () => new Response('Not found', { status: 404 }),
} satisfies ExportedHandler
