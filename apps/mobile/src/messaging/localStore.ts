/** La base local de los chats: en el móvil, SQLite cifrada; en el navegador, `localStore.web.ts`. */
export { openMessagingStore, wipeMessagingStore } from './sqliteStore';
