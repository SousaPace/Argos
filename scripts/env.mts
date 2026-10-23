/** Scripts run outside Next, which normally loads .env: load it here (Node's own loader). */
try {
  process.loadEnvFile(".env");
} catch {
  // no .env: rely on the real environment
}
