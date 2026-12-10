# Vula's passport look: short design

Approved 10 December 2026, by picking "Passport" from three mock-ups.

## Intent

A new look in **midnight burgundy and powder white** that stands out in the two-minute video and still looks official. (The colours are the user's. The reason is an assumption they were shown and did not correct.)

## Goals

- A patient sees the answer within a second of scanning.
- Every page belongs together: public page, home, issuer console, licence page, printed card, error pages.

## Non-goals

- No change to what Vula does: the Registry calls, the checks, the forms and the addresses stay as they are.
- No new dependency, web font or build step. The pages must work offline and under the strict content security policy.

## What would make it a failure

- A bad licence that looks decorative. Burgundy is close to red, so burgundy never marks a status. Only a bright orange-red means "revoked" or "not verified".
- Proof that is hidden. The full TAR id and every full checksum must still be on the page.

## Approaches

| Look | Trade-off |
|---|---|
| New colours only | Quickest, but the least memorable |
| **Passport (picked)** | More work, but it fits the subject: *vula* means "seal", and licences are official documents |
| Night pass | Boldest on a phone, but printed cards would need a second style |

## The design

- **Cover and page.** A midnight burgundy cover (`#3a0d1c`) with the chamber's name, over a powder-white page (`#faf6f5`). Both carry a fine security-print rosette.
- **The stamp is the answer.** VALID, SUSPENDED, REVOKED, EXPIRED, PENDING, NOT VERIFIED or NOT FOUND, as a large ink stamp with the date and time of the check.
- **The proof is the machine-readable zone.** The latest checksum, 64 characters in two lines, like the foot of a passport page.
- **The history is a page of stamps.** One per TAR version. A version that fails its check is stamped in orange-red.
- **"Check it yourself"** opens the TAR id, every checksum in full and how the check works.
- **Logo.** A scalloped seal whose V is also a tick. It is also the browser tab icon.

## Left to the builder

Exact sizes and spacing, how the console and printed card use the same parts, and a short stamping motion that respects "reduce motion".
