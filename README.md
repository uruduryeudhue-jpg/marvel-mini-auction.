# Marvel Mini Auction — first online website version

A mobile-friendly, fan-made auction room prototype. Each manager starts with **200 Cr**.
It supports room creation, room codes, live room updates, bidding, a host-controlled
15-second lot timer, selling a lot, and a squad/purse view.

## 1. Connect the online backend (Supabase free tier)

1. Create a project at https://supabase.com/.
2. Open **SQL Editor** in the Supabase dashboard.
3. Open `supabase/setup.sql`, copy all of it, paste into SQL Editor, and run it.
4. Open **Project Settings → API**. Copy the Project URL and the `anon` / publishable key.
5. Open `app.js` and replace:
   - `YOUR_SUPABASE_URL`
   - `YOUR_SUPABASE_ANON_KEY`
6. Save the files and deploy the folder to a static host (for example GitHub Pages or Netlify).
   For local testing, use a local static web server; opening `index.html` directly may be blocked
   by some browsers' security rules.

## 2. Play

1. Open the website on your phone.
2. Enter a manager name and tap **Create auction room**.
3. Share the six-character room code with friends.
4. Friends enter their names and the code, then tap **Join room**.
5. The host taps **Start auction**.
6. Managers bid using **BID +1 Cr**. The host taps **Sell / Next** to close the lot.
7. The winner pays from their 200 Cr purse and the character is added to their squad.

## Important prototype notes

- This is a first version, not a finished production service.
- It uses temporary browser session tokens (not full user accounts). If the host refreshes,
  the host controls are lost; create a new room for a fresh session.
- The SQL read policies are intentionally simple for a private friend-group prototype:
  room/player/bid rows are readable by anyone who has the public project endpoint. Private
  host/player session tokens are kept in separate tables that browser users cannot read.
  Do not use real personal information. Before a public launch, add stricter room-membership
  read policies, authentication, rate limits, reconnect handling, host recovery, and
  server-side auction scheduling.
- The host manually closes each lot with **Sell / Next**. The displayed countdown does not
  automatically sell a lot in this MVP.
- Character art is not bundled. The initials/name treatment avoids redistributing copyrighted
  character images. Use only artwork you have permission to use.
- No real money is involved; Cr is an in-game play currency.

## Files

- `index.html` — page structure
- `style.css` — responsive mobile-first design
- `app.js` — browser logic and Supabase connection
- `supabase/setup.sql` — database tables and secure bidding/auction functions
