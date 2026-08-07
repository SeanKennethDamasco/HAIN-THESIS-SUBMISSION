const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

// Exclude .gradle directories inside node_modules from Metro's file watcher.
// Without this, Metro's FallbackWatcher on Windows throws ENOENT when it tries
// to watch .gradle build cache folders that don't exist locally.
config.resolver.blockList = /node_modules[/\\].*[/\\]\.gradle[/\\].*/;

// Allow Metro to bundle .riv (Rive animation) files as assets
config.resolver.assetExts.push('riv');

module.exports = withNativeWind(config, { input: './global.css' });
