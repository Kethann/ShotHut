# Play Console: Data safety form answers

Play Console → Policy → App content → Data safety.

The app shows the ShotHut website, so Google counts everything the site collects through the app.
These answers match `/privacy` on the site. If you change what the site collects, update both.

## Overview questions

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (https only; release builds refuse http) |
| Do you provide a way for users to request that their data is deleted? | **Yes**: `https://YOUR-DOMAIN/delete-account` |

## Data types: collected

For each one below, answer: **Collected: Yes. Shared: No** (payment and storage providers act for us,
which Google counts as "service providers", not sharing). **Processed ephemerally: No.**

| Data type | Required or optional | Purposes | Who |
|---|---|---|---|
| Personal info → **Name** | Required | Account management, App functionality | Studio owners and team |
| Personal info → **Email address** | Required | Account management, App functionality | Studio owners and team |
| Personal info → **Phone number** | Optional | Account management, App functionality | Studio owners and team |
| Photos and videos → **Photos** | Optional | App functionality | Studios upload event photos; guests' selfies for face search |
| Photos and videos → **Videos** | Optional | App functionality | Studios (AR album videos) |
| Financial info → **Purchase history** | Required for studios | Account management | Plan payments (made on the website, not in the app) |
| App activity → **Other user-generated content** | Optional | App functionality | Event names, gallery text |
| App info and performance → **Crash logs** | Optional | Analytics | Only if error reporting is on; deleted after 90 days |

**Face data:** Play has no separate biometric type. Declare it under **Photos** (the selfie and the face
templates derived from event photos), and keep the privacy policy's face-search section as it is.

## Not collected

Location, contacts, messages, audio, health, calendar, files and docs, web browsing history,
device IDs, and advertising IDs. **No ads, and no data is sold.**

## Security practices section

- Data encrypted in transit: Yes
- Users can request deletion: Yes
- Independent security review: No (leave unchecked)
- Follows the Families policy: not applicable (the app isn't for children)
