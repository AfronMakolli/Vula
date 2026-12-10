# Vula: licences anyone can verify

*Vula* is Albanian for "seal". It is a proof of concept for BlockJump Challenge 1 (Certifications).

A framed licence on a clinic wall can't tell you whether it was suspended last week. With Vula, a professional chamber issues each licence as a **Tokenised Asset Record (TAR) on the Compellio Registry**. Every renewal, suspension, reinstatement or revocation becomes a **new version of the same TAR**. A patient or employer scans the QR code on the licence and sees whether it is valid **today**, plus its full history. Each version is checked in front of them against the checksum in the TAR's smart contract, read straight from the blockchain.

## Run it

Needs [Docker Desktop](https://www.docker.com/products/docker-desktop/) and Node.js 22.9 or newer. No API key, account or wallet is needed.

```
docker compose up -d
npm install
npm start
```

- Public site: http://localhost:3000
- Issuer console: http://localhost:3000/issuer (any username; the password is printed in the terminal, unless you set `ISSUER_PASSWORD` in `.env`)
- The Registry's own API page: http://localhost:8080/swagger

The first command starts Compellio's Registry API on port 8080 and a local test blockchain on port 8545. Issuing a licence takes a few seconds, because each one gets its own smart contract.

- **Next time:** open Docker Desktop, then run `docker compose up -d` and `npm start` again. Licences are kept.
- **Settings:** copy `.env.example` to `.env` to change the issuer's name, the password or the ports.
- **Scanning with a phone:** connect the phone to the same Wi-Fi as this computer, then scan. Vula puts the computer's current network address in the QR codes. If Windows asks, allow Node.js. Some school, office and public Wi-Fi networks keep devices apart. In that case, connect the computer to the phone's hotspot and reload the licence page.
- **Starting over:** run `docker compose down -v`, then delete the `data/` folder.
- **Without Docker:** `npm run sim` runs Vula on an offline simulator with no blockchain. It is only for working on the pages.

## Test on a live network

Set the three `DCAP__` values in `.env`, run `docker compose up -d` again and restart Vula. Both the Registry and Vula read them, so licences are registered and checked on the same network. `.env.example` has the values for the Etherlink Shadownet testnet. Free test coins are at [shadownet.faucet.etherlink.com](https://shadownet.faucet.etherlink.com), and [shadownet.explorer.etherlink.com](https://shadownet.explorer.etherlink.com) shows each TAR's contract.

Use a new wallet made only for this, and never one that holds real funds. Vula keeps a separate file in `data/` for each network, so switching back brings the earlier licences back.

## How Vula uses the Registry API

| Step | Call |
|---|---|
| Register the profiles, once | `POST /api/v1/TAR` twice: Compellio's root asset schema, then Vula's licence profile, which names the root schema's TAR in `@context` ([profiles.js](profiles.js)) |
| Issue a licence | `POST /api/v1/TAR`, which creates version 1. Its `@context` names the profile's TAR |
| Renew, suspend, reinstate, revoke | `PUT /api/v1/TAR/{tarId}`, which adds a version |
| Read a licence | `GET /api/v1/TAR/{tarId}` for the latest version, `GET /api/v1/TAR/version/{tarId}:{n}` for each earlier one |

Registrations are sent one at a time, because the Registry does not support parallel ones.

### What happens when someone checks a licence

1. Vula reads every version from the Registry API.
2. It recomputes each version's checksum: SHA-256 of the canonical JSON (JCS, RFC 8785).
3. It asks the TAR's smart contract for `totalVersions()` and each `getChecksum(...)`. These calls go straight to the blockchain, not through the Registry.
4. The licence counts as verified only if everything matches.

So Vula catches a registry record that was edited, even if its checksum was rewritten to fit. It also catches a registry that leaves out the newest version, for example to hide a suspension.

Two details from the DCAP.Web source matter to anyone repeating this check:

- The contract counts versions from 0 and the API from 1, so API version `n` is `getChecksum(n - 1)`.
- DCAP.Web hashes the JSON exactly as it receives it. Vula sends it already in canonical form, so the checksum is the same either way.

One licence version (the TAR data):

```json
{
  "@context": "urn:tar:eip155.31337:<licence profile TAR>",
  "@type": "ProfessionalLicence",
  "licenceNumber": "DOC-2026-0001",
  "holder": { "name": "Arta Berisha", "profession": "General practitioner" },
  "issuer": { "name": "Demo Chamber of Physicians" },
  "status": "suspended",
  "validFrom": "2026-12-10",
  "validUntil": "2031-12-10",
  "event": { "type": "suspended", "date": "2026-12-10", "note": "Under disciplinary review" }
}
```

## Two-minute demo

1. **The problem (0:00).** A paper licence shows only what was true on the day it was printed.
2. **Issue (0:10).** In the issuer console, issue a licence. It becomes TAR version 1. Open the printable card with its QR code.
3. **Verify (0:35).** Scan the QR code with a phone. The page is stamped **VALID** with the time of the check, and says "matches the checksum stored on the blockchain". "Check it yourself" opens the TAR id and every checksum.
4. **Suspend (0:55).** Suspend the licence with a reason. That registers version 2. Scan again: **SUSPENDED**, with the reason and both versions in the history.
5. **Tamper (1:15).** Delete the suspension from the Registry's own files, as a dishonest operator could. Reload the page: **NOT VERIFIED**, because the blockchain still holds version 2.
6. **Adoption (1:40).** The buyer is the professional chamber, which issues and renews licences. The users are patients, clinics and employers. The card never goes stale because it carries no status, only a link to the live record.

For step 5, run these in PowerShell. The first keeps a copy. The second deletes the Registry's newest entry, so the suspension must be the last thing registered.

```
docker exec vula-registry-registry-api-1 cp /data/TARReceipts.csv /data/backup.csv
docker exec vula-registry-registry-api-1 sed -i '$ d' /data/TARReceipts.csv
```

Put it back before registering anything else:

```
docker exec vula-registry-registry-api-1 cp /data/backup.csv /data/TARReceipts.csv
```

## Tests

```
npm test
```

They need no Docker. They cover the licence lifecycle as TAR versions, the profile TARs, a registry that edits a record, hides a suspension or is wiped, a blockchain that is down or misses an update, page rendering and the stamp for every status, the issuer login and the cross-site form check.

## Known limits

- The Registry in `docker-compose.yml` has no login: whoever can reach it can add a version to any licence. That is why its port is open to this computer only. A real chamber would use Compellio's hosted Gateway.
- DCAP.Web reports success even when an update never reaches the blockchain, and that licence then stays "Not verified" for good. So Vula sends no change while the blockchain is down. A write can still fail for another reason, such as a wallet with no coins left.
- The files in `data/` link licence numbers to TAR ids, for one issuer running one copy of Vula.
- The issuer's list of licences shows the last known status. The live check runs when a licence is opened.
- The issuer console has one shared password (HTTP Basic auth). Staff need their own accounts before a pilot.

### Hosted Gateway

Vula can also talk to Compellio's hosted Gateway, which uses an API key. Set `REGISTRY_URL` and `REGISTRY_API_KEY`, and set `DCAP__BlockchainUrl` to the network the Gateway writes to. The key is sent as `X-Session-Key`; `REGISTRY_NETWORK` and `REGISTRY_ISSUER_DOMAIN` are sent as `X-Blockchain` and `X-Issuer-Domain`. The Gateway confirms registrations later, so Vula shows "pending" until it does. This follows Compellio's open-source BCBCTI client and has not been tested against the Gateway itself.
