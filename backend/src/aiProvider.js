/**
 * Builds the AI insight service from the settings: Ollama (free, on Ollama
 * Cloud or a self-hosted server) when OLLAMA_HOST or OLLAMA_API_KEY is set,
 * otherwise off (the app then shows that insights are unavailable).
 */
const { createInsightService, createOllamaGenerator } = require('./aiInsights');
const config = require('./config');
const { createOllamaClient } = require('./ollama');

function createAi() {
  if (config.aiProvider !== 'ollama') {
    return { insights: createInsightService({ generate: null }), description: 'off (set OLLAMA_API_KEY to turn on)' };
  }
  const client = createOllamaClient(config.ollama);
  return {
    insights: createInsightService({ generate: createOllamaGenerator({ client }) }),
    description: `Ollama (${config.ollama.model} at ${config.ollama.host})`,
  };
}

module.exports = { createAi };
