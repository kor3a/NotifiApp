/**
 * Expo app config (CNG / prebuild).
 *
 * android/ is generated from this file by `npx expo prebuild` and is no longer
 * checked in — edit this config, never the generated Gradle/manifest files.
 *
 * The Maps key is read from the environment so it can live in an EAS secret;
 * the fallback keeps local builds working. A Google Maps *Android* key ships
 * inside the APK by design and is secured by the package-name + signing-SHA1
 * restriction in Google Cloud, not by being kept private.
 */
const MAPS_API_KEY =
  process.env.MAPS_API_KEY || 'AIzaSyDfqvH3s2BwiwmAy46AT4NLYAjboTF4gkY';

// OAuth client of type 3 ("web") from google-services.json. Google Sign-In on
// Android hands back an ID token minted for this client, which is what Firebase
// Auth verifies — the Android OAuth client (type 1, keyed by package name +
// signing SHA-1) authorizes the request but is never named here. Not a secret:
// it only identifies the Firebase project's web client, and it is already
// embedded in google-services.json, which ships inside the APK.
const GOOGLE_WEB_CLIENT_ID =
  process.env.GOOGLE_WEB_CLIENT_ID ||
  '903190692128-pvjlr0hn70tdf1834o2toh4117oeqsh0.apps.googleusercontent.com';

// Logo.dev *publishable* token for store logos the shared catalog doesn't have
// (src/services/storeLogoService.ts). Safe to ship — it only goes into image
// URLs; Brand Search uses the secret key inside the `logoBrandSearch` Cloud
// Function. The same value as LOGO_DEV_TOKEN in the iOS Secrets.xcconfig. Kept
// out of the repo like the iOS copy: set it in .env or as an EAS env variable.
// Unset, logos come from the catalog only.
const LOGO_DEV_TOKEN = process.env.LOGO_DEV_TOKEN || '';


module.exports = {
  expo: {
    name: 'Allim',
    slug: 'allim',
    // The Expo account that owns the EAS project below. Required because the
    // project belongs to the kor3as-team organization rather than to a personal
    // account — without it, EAS rejects builds from any individual member.
    owner: 'kor3as-team',
    version: '1.0.2',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    // The RN 0.76 old architecture — notifee, react-native-geolocation-service
    // and react-native-background-fetch are not all Fabric-ready yet.
    newArchEnabled: false,
    jsEngine: 'hermes',
    assetBundlePatterns: ['**/*'],
    // Without this, expo-splash-screen copies its teal into AppTheme's status
    // bar colour. App.tsx makes the bar transparent once JS runs; this keeps the
    // window's own default as it was. (Prebuild warns that it differs from the
    // splash colour — that is intended.)
    androidStatusBar: {backgroundColor: '#ffffff'},
    // Prebuild turns the icon into @drawable/notification_icon, and the Firebase
    // messaging plugin makes that FCM's default icon. App.tsx uses the same
    // drawable. Android draws only the alpha channel, so it must be white on
    // transparent; the colour tints it in the expanded notification.
    notification: {
      icon: './assets/notification-icon.png',
      color: '#0B7285',
    },

    android: {
      package: 'com.allimandroid',
      versionCode: 1,
      googleServicesFile: './google-services.json',
      // The storefront artwork shrunk onto its own teal so it sits inside the
      // adaptive icon's safe zone — launchers crop the outer third to a circle
      // or squircle, which would clip the full-bleed icon.png.
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#0B7285',
      },
      permissions: [
        'android.permission.INTERNET',
        // Geofencing around saved stores.
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.ACCESS_BACKGROUND_LOCATION',
        // Reminder + FCM notifications.
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.VIBRATE',
        'android.permission.RECEIVE_BOOT_COMPLETED',
        // No photo or camera permission: reminder photos and profile pictures
        // come from react-native-image-picker's launchImageLibrary, which opens
        // the system photo picker and needs none. Nothing calls launchCamera.
      ],
      // Google Play only lets an app hold the photo/video permissions if a
      // whole-library gallery is its core feature, and rejects the release
      // otherwise. Blocked so no library's manifest can merge them back in.
      blockedPermissions: [
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
        // The app shows no ads and uses no advertising ID (Play's Advertising
        // ID declaration says so). Blocked so a Google library such as Firebase
        // can't merge it back in.
        'com.google.android.gms.permission.AD_ID',
      ],
      config: {
        googleMaps: {apiKey: MAPS_API_KEY},
      },
    },

    plugins: [
      [
        'expo-splash-screen',
        {
          // The icon artwork on its own teal, minus the check badge: the launch
          // animation (src/components/LaunchScreen.tsx) carries on from this
          // exact frame and stamps the badge on. Android 12+ masks the splash
          // icon to a 192dp circle; at 200dp the storefront still sits inside it
          // and only the teal corners are clipped, invisibly, against the teal
          // background. Regenerate with scripts/render_launch_logo.js.
          image: './assets/splash-logo.png',
          imageWidth: 200,
          backgroundColor: '#0B7285',
        },
      ],
      '@react-native-firebase/app',
      '@react-native-firebase/auth',
      '@react-native-firebase/messaging',
      [
        'expo-build-properties',
        {
          android: {
            minSdkVersion: 24,
            // Compiling against 36 needs a newer Android Gradle Plugin than RN
            // 0.76 ships (8.6). Play only checks the target, and compiling
            // against 35 doesn't change how Android treats a target-36 app.
            compileSdkVersion: 35,
            targetSdkVersion: 36,
            buildToolsVersion: '35.0.0',
            // RN 0.76's Gradle plugin requires Kotlin < 2.0.
            kotlinVersion: '1.9.25',
            // Store .so files uncompressed and page-aligned so the loader can
            // mmap them on 16 KB page-size devices (Android 15+).
            useLegacyPackaging: false,
            usesCleartextTraffic: true,
            // Notifee's local maven repo is added by ./plugins/withAllimNativeBuild
            // instead of extraMavenRepos: that option injects the URL verbatim
            // into every project, so a relative path resolves against each
            // subproject's own dir (wrong for :app) and "$rootDir" is not
            // expanded. The plugin emits real Groovy, which handles both.
            extraProguardRules: '-keep class com.allimandroid.** { *; }',
          },
        },
      ],
      [
        'expo-font',
        {
          // Of the icon fonts only Ionicons is used, so embed that one family
          // instead of pulling in all 19 via react-native-vector-icons' fonts.gradle.
          // The tutorial's own type (iOS TutorialType): Besley for headlines,
          // Atkinson Hyperlegible Next for text. Both SIL OFL; the licenses
          // sit beside them in assets/fonts.
          fonts: [
            './node_modules/react-native-vector-icons/Fonts/Ionicons.ttf',
            './assets/fonts/Besley-SemiBold.ttf',
            './assets/fonts/Besley-Bold.ttf',
            './assets/fonts/Besley-ExtraBold.ttf',
            './assets/fonts/Besley-Black.ttf',
            './assets/fonts/AtkinsonHyperlegibleNext-Regular.ttf',
            './assets/fonts/AtkinsonHyperlegibleNext-Medium.ttf',
            './assets/fonts/AtkinsonHyperlegibleNext-SemiBold.ttf',
            './assets/fonts/AtkinsonHyperlegibleNext-Bold.ttf',
          ],
        },
      ],
      // Adds the google-services Gradle plugin/classpath the sign-in SDK needs.
      // Called with no options so it reads google-services.json rather than
      // asking for a standalone client id; the Firebase plugins above apply the
      // same Gradle edits, and both sides no-op when they are already present.
      '@react-native-google-signin/google-signin',
      // Must come after expo-build-properties so its Gradle edits land on top.
      './plugins/withAllimNativeBuild',
      'expo-dev-client',
    ],

    extra: {
      // Read at runtime by src/services/googleAuthService.ts.
      googleWebClientId: GOOGLE_WEB_CLIENT_ID,
      // Read at runtime by src/services/storeLogoService.ts.
      logoDevToken: LOGO_DEV_TOKEN,
      eas: {
        // The EAS project this app builds under. `eas init` cannot write this
        // itself because app.config.js is a dynamic config, so it is set here.
        // Not a secret — it only identifies the project, and access is
        // controlled by your Expo account.
        projectId:
          process.env.EAS_PROJECT_ID || 'c0718b2f-967f-4cdf-9915-dda86b1ead0e',
      },
    },
  },
};
