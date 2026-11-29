# SyncState

SyncState is the outbox status of one captured record (PRD §8.1, TRD §12.4). It is a dot plus words, quieter than a status chip because it describes transport, not truth.

| State | Class | Copy |
|---|---|---|
| `LOCAL_ONLY` | `mv-sync--local` | On this device only |
| `QUEUED` | `mv-sync--queued` | Waiting to upload |
| `UPLOADING` | `mv-sync--uploading` | Sending evidence… |
| `STORED` | `mv-sync--stored` | Uploaded; verification pending |
| `PROCESSED` | `mv-sync--processed` | Recorded in MORVEN |
| `REJECTED` | `mv-sync--rejected` | Needs attention · `reasonCode` |

## Rules
- Show `PROCESSED` only when the ingest result or `processing/{clientEventId}` says so.
- `REJECTED` always names the reason code in mono and offers "Resubmit as new record".
- The shell badge shows the count of items not yet processed.
