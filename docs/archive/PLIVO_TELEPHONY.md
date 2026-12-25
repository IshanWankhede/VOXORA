> **ARCHIVED / SUPERSEDED (2026-12-25).** Historical record only. Nothing here is to be built. See ADR-012 in [DECISIONS](../DECISIONS.md).

# Plivo India Telephony (checked 2026-12-25)

## Findings
| Topic | Status |
|---|---|
| Indian numbers | Verified: India data-region account only (cannot be changed later) plus accepted KYC |
| KYC documents | Verified: one of GST certificate, Certificate of Incorporation, Udyam. PAN alone rejected |
| Individual student | **Treat as not eligible.** One overview line mentions individual KYC, but the KYC page lists business documents only; confirm with Plivo support |
| Usage | Verified: business purposes only |
| Caller ID | Verified: must be a Plivo number rented on the account |
| Media | Verified: both legs within India (`violates_media_anchoring` otherwise) |
| Number series | 022/080-style fixed line: service/transactional only; 140: promotional with explicit consent; 1600/1601: restricted entities |
| LiveKit compatibility | Documented by LiveKit (Plivo quickstart) with region pinning |
| TRAI | 2026 amendment covers application and AI-voice calls; read the notified regulation and take advice before any real use |
| DLT | Whether DLT registration applies to your case is **unverified**; ask Plivo |
| Pricing | Not stated here; check the Plivo console |

A consent record in this app is **not** by itself regulatory compliance.

## Gate before TELEPHONY_MODE=sip
- [ ] Registered business or institution account holder authorises the project
- [ ] India data region and approved KYC
- [ ] Number of the correct series rented
- [ ] Use case confirmed with Plivo (service vs promotional)
- [ ] Zentrunk outbound trunk with credentials
- [ ] LiveKit trunk with India pinning
- [ ] `SIP_ALLOWED_NUMBERS` holds only consenting test phones
- [ ] `ALLOW_REAL_CALLS=true`

## Setup outline
1. Plivo console → Zentrunk → outbound trunk; add credential list.
2. Note termination domain and rented number.
3. Create LiveKit outbound trunk (see LIVEKIT).
4. One supervised call to your own consenting number; inspect both providers' logs.

## Fallbacks
1. `mock`: scripted statuses, no audio.
2. `web`: real agent with browser microphone. Recommended for demos.
3. A college or registered organisation may act as account holder.
4. International routes to India from a non-India account show a foreign caller ID and do not meet the domestic model; do not rely on them.
