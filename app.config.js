// app.config.js — replaces app.json
const fs = require('fs');
const path = require('path');

let localEas = {};
try {
  const localEasPath = path.join(__dirname, 'eas.local.json');
  if (fs.existsSync(localEasPath)) {
    localEas = JSON.parse(fs.readFileSync(localEasPath, 'utf8'));
  }
} catch {
  localEas = {};
}

module.exports = ({ config }) => {
  const owner = localEas.owner || config?.owner;
  const projectId = localEas.projectId || config?.extra?.eas?.projectId;

  return {
    ...config,
    ...(owner ? { owner } : {}),
    name: 'RIP-IT',
    slug: 'rip-it',
    version: '2.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'rip-it',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'com.riplabs.ripit',
    icon: './assets/images/icon.png',
  },
  android: {
    adaptiveIcon: {
      backgroundColor: '#0A0A0A',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    permissions: [
      'android.permission.INTERNET',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PROCESSING',
      'android.permission.POST_NOTIFICATIONS',
    ],
    package: 'com.riplabs.ripit',
    versionCode: 10,
  },
  web: {
    output: 'single',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#0A0A0A',
        android: {
          image: './assets/images/splash-icon.png',
          // 192 matches the xxxhdpi source resolution and renders crisp on all
          // densities. The Expo splash plugin scales this down for lower-dpi
          // screens rather than scaling up from a tiny source.
          imageWidth: 192,
        },
      },
    ],
    'expo-sqlite',
    'expo-share-intent',
    [
      'expo-build-properties',
      {
        android: {
          useLegacyPackaging: true,
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    router: {},
    ...(projectId ? { eas: { projectId } } : {}),
  },
  };
};
