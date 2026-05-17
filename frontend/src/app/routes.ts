// Routes are defined in routes.tsx (JSX required for ProtectedRoute elements).
// This file exists only because Vite resolves .ts before .tsx; it re-exports
// the router so App.tsx can import from "./routes" without extension.
export { router } from "./routes.tsx";
