// Product Hunt titles are product names and GitHub titles are owner/repo; translating them turned
// Skylight into 天窗 and stable-diffusion.cpp into 稳定扩散.cpp. Such titles stay as published.
const NAME_TITLE_SOURCES = new Set(['producthunt']);
const REPOSITORY_NAME = /^[\w.-]+\/[\w.-]+$/;

function isNameTitle(entry) {
  return NAME_TITLE_SOURCES.has(entry?.sourceId) || REPOSITORY_NAME.test(String(entry?.title || '').trim());
}

module.exports = { isNameTitle };
