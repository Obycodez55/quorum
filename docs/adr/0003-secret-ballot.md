# Ballots are secret

Who voted and what they chose are stored apart. When a voter casts a ballot (Phase 3), one transaction writes a Participation record (`voterId`, `positionId`, with a unique index, the real one-vote guard) and a Ballot record (`votingSessionId`, `positionId`, `candidateId`) that has no link to the voter. Ballots have no timestamps and a random id instead of an ObjectId, because an ObjectId contains its creation time and would let the two records be matched by time. The alternative, an auditable `Vote` with `voterId` next to `candidateId`, lets anyone with database access, admins included, see who voted for whom. For the elections Quorum runs, that is a bigger risk to trust than losing per-voter recounts.

## Consequences

- Nobody can prove later how a given voter voted. Disputes are settled on counts and on who participated.
- The transaction is why MongoDB runs as a replica set (Phase 0).
- Logs must never put a voter and a candidate in the same line.
- A verifiable receipt for voters could be added later without changing this split.
