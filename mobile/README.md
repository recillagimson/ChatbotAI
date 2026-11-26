# SpeedSettr iOS app

Expo (React Native) app for SpeedSettr clients. Version 1 has three screens:

- **Login**: email and password from the client's SpeedSettr account. There is no signup or billing in the app (Apple would require in-app purchase); accounts and plans stay on the website.
- **Dashboard**: needs-attention, unread, paused and AI-reply counts, the needs-attention queue, and each chatbot's on/off switch (`chatbots.is_active`, the same master switch as the website's Overview tab).
- **Inbox**: conversations with search and filters (All, Unread, Needs attention, AI paused). A thread shows the messages and lets the owner **Pause AI** / **Resume AI** for that one lead (`conversations.status = 'ai_paused'`) and un-mute a lead who texted a stop word.

## How it talks to SpeedSettr

The app signs in to the same Supabase project as the website and reads and writes through Row Level Security, so a client only ever sees their own data. Every query also filters on `user_id`, because a SpeedSettr team account can read every workspace through the superadmin RLS overlays.

The one server call is `POST /api/mobile/conversations/[id]/followup-flag` (Bearer token), made after a pause, resume or un-mute so the ManyChat `ss_no_followup` tag follows, exactly as the website does. That route must be deployed before the app ships.

## Run it

```bash
cd mobile
npm install
cp .env.example .env.local   # fill in the Supabase URL + anon key
npx expo run:ios             # builds and opens the iOS simulator
```

`EXPO_PUBLIC_API_URL` points the app at the website (default `https://www.speedsettr.com`).

## Ship it

`.env.local` is not uploaded to EAS, so set the three `EXPO_PUBLIC_*` values once as EAS environment variables (production):

```bash
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value <url> --visibility plaintext
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <anon key> --visibility plaintext
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_API_URL --value https://www.speedsettr.com --visibility plaintext
```

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform ios --profile production
npx eas-cli@latest submit --platform ios
```

Before submitting to App Review, add a demo login (an account with a chatbot and a few conversations) in App Store Connect under App Review Information, plus the privacy policy URL.

Checks: `npx tsc --noEmit`, `npx expo lint`, `npx expo-doctor`.
