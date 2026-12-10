import { createClient } from "npm:@supabase/supabase-js@2";
import { Chess } from "npm:chess.js@1.4.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const UCI = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;
function applyUci(chess: Chess, uci: string) {
  const match = UCI.exec(uci);
  if (!match) throw new Error("Invalid stored move notation: " + uci);
  const move = chess.move({ from: match[1], to: match[2], ...(match[3] ? { promotion: match[3] } : {}) });
  if (!move) throw new Error("Stored move is not legal: " + uci);
  return move;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Sign in to ROOTS first." }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authClient = createClient(url, anonKey, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false } });
    const { data: userData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !userData.user) return json({ error: "Invalid ROOTS session." }, 401);
    const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();
    const action = body.action;
    const matchId = body.match_id;
    if (!matchId) return json({ error: "Match not specified." }, 400);
    const { data: match, error: matchError } = await db.from("democracy_matches").select("*").eq("id", matchId).single();
    if (matchError || !match) return json({ error: "Match not found." }, 404);

    if (action === "vote") {
      if (match.status !== "live" || match.turn_number !== body.turn_number || match.fen !== body.expected_fen) return json({ error: "Board changed. Refresh and vote again." }, 409);
      if (!match.turn_deadline_at || Date.now() >= Date.parse(match.turn_deadline_at)) return json({ error: "வாக்குப்பதிவு நேரம் முடிந்துவிட்டது." }, 409);
      const pattern = UCI.exec(String(body.uci ?? ""));
      if (!pattern) return json({ error: "Invalid move notation." }, 400);
      const chess = new Chess(match.fen);
      const legal = chess.moves({ verbose: true }).find((m: any) => m.from === pattern[1] && m.to === pattern[2] && (m.promotion ?? "") === (pattern[3] ?? ""));
      if (!legal) return json({ error: "இந்த நகர்வு சட்டப்படி செல்லாது." }, 400);
      const { data, error } = await db.rpc("democracy_record_vote", {
        p_match_id: matchId, p_turn_number: match.turn_number, p_user_id: userData.user.id,
        p_uci: body.uci, p_expected_fen: match.fen,
      });
      if (error) return json({ error: error.message }, 409);
      return json({ voted: true, move: legal.san, result: data });
    }

    if (action === "finalize") {
      if (match.status !== "live" || match.turn_number !== body.turn_number) return json({ error: "Turn already resolved." }, 409);
      if (!match.turn_deadline_at || Date.now() < Date.parse(match.turn_deadline_at)) return json({ error: "வாக்குப்பதிவு இன்னும் முடியவில்லை." }, 409);
      const { data: votes, error: votesError } = await db.from("democracy_votes").select("uci,voted_at").eq("match_id", matchId).eq("turn_number", match.turn_number);
      if (votesError) return json({ error: votesError.message }, 500);
      if (!votes?.length) return json({ no_votes: true }, 200);
      const tally = new Map<string, { count: number; first: number }>();
      for (const vote of votes) {
        const entry = tally.get(vote.uci) ?? { count: 0, first: Number.MAX_SAFE_INTEGER };
        entry.count++;
        entry.first = Math.min(entry.first, Date.parse(vote.voted_at));
        tally.set(vote.uci, entry);
      }
      const ranked = [...tally.entries()].sort((a,b) => b[1].count-a[1].count || a[1].first-b[1].first || a[0].localeCompare(b[0]));
      const [uci, result] = ranked[0];
      const tieBreak = ranked.length > 1 && ranked[1][1].count === result.count;

      // Replay the complete game so repetition-based draw rules remain accurate.
      const { data: history, error: historyError } = await db.from("democracy_moves").select("uci").eq("match_id", matchId).order("turn_number");
      if (historyError) return json({ error: historyError.message }, 500);
      const chess = new Chess();
      try { for (const item of history ?? []) applyUci(chess, item.uci); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "Move history is invalid." }, 500); }
      if (chess.fen() !== match.fen) return json({ error: "Move history and board position do not match. Ask the Game Master to inspect the match." }, 409);
      const move = applyUci(chess, uci);
      let gameResult: string | null = null;
      if (chess.isCheckmate()) gameResult = match.current_color === "w" ? "வெள்ளை அணி வெற்றி · Checkmate" : "கருப்பு அணி வெற்றி · Checkmate";
      else if (chess.isStalemate()) gameResult = "சமநிலை · Stalemate";
      else if (chess.isDraw()) gameResult = "ஆட்டம் சமநிலையில் முடிந்தது";
      const { data, error } = await db.rpc("democracy_commit_move", {
        p_match_id: matchId, p_turn_number: match.turn_number, p_expected_fen: match.fen,
        p_uci: uci, p_san: move.san, p_fen_after: chess.fen(), p_vote_count: result.count,
        p_tie_break: tieBreak, p_result: gameResult,
      });
      if (error) return json({ error: error.message }, 409);
      return json({ committed: true, san: move.san, uci, votes: result.count, tie_break: tieBreak, result: gameResult, data });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unexpected server error." }, 500);
  }
});