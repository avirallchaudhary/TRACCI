const { getDefaultConfig } = require('expo/metro-config');

/**
 * Expo SDK 58 automatically resolves monorepo watchFolders and nodeModulesPaths
 * from pnpm-workspace.yaml via @expo/metro-config.
 *
 * @type {import('expo/metro-config').MetroConfig}
 */
const config = getDefaultConfig(__dirname);

module.exports = config;
