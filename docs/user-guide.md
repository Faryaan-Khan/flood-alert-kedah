# User guide

Banjir Alert Kedah works in any modern phone or computer browser. You can add it to your home screen like an app (browser menu → *Add to Home screen* / *Install app*). Switch between English and Bahasa Melayu with the **BM / EN** button at the top.

## Everyone (no account needed)

### See what is happening

The **Map** page shows:

- **Active alerts** in the side panel, newest first, and as a coloured circle around the district on the map: yellow for *Advisory*, orange for *Warning*, red for *Evacuate*. Tap an alert to zoom to its district.
- **Verified flood reports** from the last 24 hours as coloured dots (yellow ankle-deep, orange knee-deep, red waist-deep). Tap a dot for the time and note.
- **Relief centres** as blue dots. Tap one for its capacity.

If a new alert is published while the map is open, a banner appears at the top right straight away.

### Find the nearest relief centre

Tap **Find my nearest relief centre** and allow location access. The three closest open centres are listed with their distance and capacity. **Google Maps** and **Waze** open turn-by-turn directions. Centres marked full or closed are listed last. Your location is used only on your phone and is not saved.

## Residents

### Create an account

Open **Sign in** → *New here? Create an account*, or use *Continue with Google*. Every new account is a resident account.

### Report a flood

1. Open **Report flood**.
2. Tap **Use my location**. The district is filled in for you; change it if it is wrong.
3. Choose how deep the water is: **Ankle**, **Knee** or **Waist**.
4. Optionally add a photo (it is shrunk on your phone before upload) and a short note, such as the street name.
5. Tap **Send report**.

Your report goes to the admins for checking and appears on the public map once verified. Photos are seen only by you and the admins.

**No signal?** Send the report anyway. The app keeps it and sends it automatically when your phone reconnects. A grey bar at the top tells you when you are offline.

### Track your reports

**My reports** lists your reports with their status: *Pending*, *Verified* or *Rejected*.

### Get push alerts for your district

Open **Account**, choose **My district**, tap **Save**, then **Enable push alerts** and allow notifications. You will get a notification for every alert in that district, even when the app is closed. Evacuation alerts stay on screen until you dismiss them. To switch district, choose the new one and tap **Enable push alerts** again.

## Admins

Admin rights are granted by the project owner (see [deployment](deployment.md#6-make-yourself-admin)).

### Review reports

The **Admin** page lists pending reports with a **score from 0 to 100** (top right of each card). Higher means more likely to be real: other residents nearby reported the same thing, the water levels agree, there is a photo, and the reporter's past reports were accurate. Red-edged cards (score 60 or more) come first. The [corroboration score](corroboration-score.md) page explains the formula.

For each report: **Photo** shows the picture, **Verify** puts it on the public map, **Reject** hides it. Both are recorded with your account and the time.

### Publish an alert

1. Fill in **District**, **Severity**, **Title** and **Message** under *Publish district alert*, or press **Draft alert from this report** on a report to pre-fill them.
2. Press **Publish and notify**.

The alert appears instantly in every open app and is pushed to every phone subscribed to that district. The confirmation shows how long the push took. It is also published on the open CAP feed for other alert systems.

When the situation is over, press **End alert** under *Active alerts*.

### Dashboard

**Dashboard** shows totals of pending, verified and rejected reports, active alerts by severity, and a bar per district. Press **Refresh** to update.
