// Dedicated Vercel Function entrypoint for the private administration panel.
// This avoids Vercel treating the Discord bot package as a custom server.
export { default } from "../dist/admin/server.js";
