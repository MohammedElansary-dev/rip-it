import { initDb } from '@/db/db';
import { transcriberService } from '@/services/transcriber';
import { MaterialIcons } from '@expo/vector-icons';
import { Tabs, useRouter } from 'expo-router';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Alert, PermissionsAndroid, Platform, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Prevent auto-hiding of the splash screen
SplashScreen.preventAutoHideAsync().catch(() => {});

// ─── Acid Lime Utility Design Tokens ────────────────────────────────────────
const C = {
  background: '#0A0A0A',
  surface: '#111111',
  surfaceContainer: '#1A1A1A',
  outline: '#2A2A2A',
  primary: '#FFFFFF',
  accentLime: '#CDFF00',
  secondary: '#C6C6C7',
  onBackground: '#E5E2E1',
};

function MainTabs() {
  const insets = useSafeAreaInsets();
  // Bar height = fixed 56px content zone + nav inset + bottom gap
  const bottomGap = Platform.OS === 'android' ? 16 : 20;
  const tabBarPaddingBottom = Platform.OS === 'android' ? insets.bottom + bottomGap : 20;
  const tabBarHeight = Platform.OS === 'android' ? 56 + insets.bottom + bottomGap : 80; // increase the size of the buttom nav button 

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: C.surface,
          borderTopWidth: 1,
          borderTopColor: C.outline,
          elevation: 0,
          shadowOpacity: 0,
          height: tabBarHeight,
          paddingBottom: tabBarPaddingBottom,
          paddingTop: 10,
        },
        tabBarActiveTintColor: C.accentLime,
        tabBarInactiveTintColor: C.secondary,
        tabBarLabelStyle: {
          fontSize: 10,
          letterSpacing: 0.8,
          textTransform: 'uppercase',
          fontWeight: '500',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Transcribe',
          tabBarIcon: ({ color, focused }) => (
            <MaterialIcons
              name={focused ? 'mic' : 'mic-none'}
              color={color}
              size={22}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'History',
          tabBarIcon: ({ color }) => (
            <MaterialIcons name="history" color={color} size={22} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color }) => (
            <MaterialIcons name="settings" color={color} size={22} />
          ),
        }}
      />
    </Tabs>
  );
}

// Watches for incoming share intents and always redirects to the Transcribe tab
function ShareIntentRedirector() {
  const { hasShareIntent } = useShareIntentContext();
  const router = useRouter();

  useEffect(() => {
    if (hasShareIntent) {
      router.navigate('/');
    }
  }, [hasShareIntent]);

  return null;
}

async function requestNotificationPermission() {
  // ─── iOS SUPPORT NOTE ──────────────────────────────────────────────────────
  // This function is Android-only. PermissionsAndroid does not exist on iOS.
  // For iOS support, replace this entire function with expo-notifications:
  //
  //   import * as Notifications from 'expo-notifications';
  //   const { status } = await Notifications.requestPermissionsAsync();
  //
  // Also add 'expo-notifications' to package.json and configure it in app.json.
  // The caller in RootLayout is already guarded with Platform.OS === 'android'
  // so you'll need to remove that guard and let expo-notifications handle both.
  // ──────────────────────────────────────────────────────────────────────────
  // POST_NOTIFICATIONS is only a runtime permission on Android 13+ (API 33+)
  if ((Platform.Version as number) < 33) return;

  try {
    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      {
        title: 'Allow Notifications',
        message:
          'Rip IT needs notification permission to alert you when a transcription finishes in the background.',
        buttonPositive: 'Allow',
        buttonNegative: 'Deny',
      }
    );
    if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
      Alert.alert(
        'Notifications Disabled',
        'You won\'t be notified when transcription finishes. You can enable this in your device Settings → Apps → Rip IT → Notifications.',
        [{ text: 'OK' }]
      );
    }
  } catch (_) {}
}

export default function RootLayout() {
  useEffect(() => {
    initDb().catch(console.error);
    SplashScreen.hideAsync().catch(() => {});
    // Fire-and-forget: checks if 1 day has passed since last yt-dlp update
    // and silently updates to the nightly build if due. Never blocks the UI.
    transcriberService.autoUpdateYtDlpIfDue().catch(() => {});

    // Request notification permission on Android 13+
    if (Platform.OS === 'android') {
      requestNotificationPermission();
    }
  }, []);

  return (
    <ShareIntentProvider>
      <StatusBar barStyle="light-content" backgroundColor={C.background} />
      <ShareIntentRedirector />
      <MainTabs />
    </ShareIntentProvider>
  );
}
