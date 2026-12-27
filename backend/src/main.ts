import { create } from "./http.js";
const app = await create();
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 3000), "127.0.0.1");
console.log(JSON.stringify({ event: "ready", pid: process.pid }));
