import { NextResponse } from "next/server";
import { adminDb, HttpError } from "@/lib/server-auth";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { validateAndSanitizeBoard } from "@/lib/squares-validation";
import {
  resolveSquaresLiveScore,
  applyLiveQuartersToBoard,
  lookupSquaresPoolDoc,
} from "@/lib/squares-live-score";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit(`squares_live_score:${ip}`, 60, 60_000);

    const { searchParams } = new URL(request.url);
    const topTeamQuery = searchParams.get("top") || "";
    const leftTeamQuery = searchParams.get("left") || "";
    const requestedGameId = searchParams.get("gameId") || "";
    const rawPoolId = (searchParams.get("poolId") || "").trim();

    const liveRes = await resolveSquaresLiveScore({
      topTeamQuery,
      leftTeamQuery,
      requestedGameId,
    });

    // If a poolId is passed, evaluate against the pool's stored board settings and persist any newly completed quarters
    if (rawPoolId) {
      try {
        const db = adminDb();
        const found = await lookupSquaresPoolDoc(db, rawPoolId);
        if (found) {
          const data = found.docSnap.data();
          const storedBoard = validateAndSanitizeBoard(data?.board || data);
          if (
            storedBoard.autoSyncScores !== false &&
            (storedBoard.topTeam || storedBoard.leftTeam || storedBoard.selectedGameId)
          ) {
            const storedMatch = await resolveSquaresLiveScore({
              topTeamQuery: storedBoard.topTeam || "",
              leftTeamQuery: storedBoard.leftTeam || "",
              requestedGameId: storedBoard.selectedGameId || "",
            });
            const synced = applyLiveQuartersToBoard(storedBoard, storedMatch.matchedGame);
            if (synced.changed) {
              await found.docSnap.ref
                .set(
                  { board: synced.board, updatedAt: new Date().toISOString() },
                  { merge: true }
                )
                .catch(() => null);
            }
          }
        }
      } catch (persistErr) {
        console.warn("Non-blocking live-score pool persistence warning:", persistErr);
      }
    }

    return NextResponse.json(
      {
        success: true,
        ...liveRes,
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Live score API error:", err);
    const msg = err instanceof Error ? err.message : "Failed to fetch live score";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
