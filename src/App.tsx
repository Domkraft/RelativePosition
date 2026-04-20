import React, { useEffect, useState, useMemo } from "react";
import { GoogleGenAI, Type } from "@google/genai";
import { motion, AnimatePresence } from "motion/react";
import { Loader2, TrendingUp, Table, RefreshCcw, Info } from "lucide-react";
import { cn } from "./lib/utils";

// Types
interface TeamData {
  rank: number;
  name: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalDiff: string;
  points: number;
  ppm: number;
}

interface SvtResponse {
  data: {
    subPages: {
      altText: string;
    }[];
  };
}

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const TEAM_LOGOS: Record<string, string> = {
  "AIK": "https://klubbmarken.com/Klubbmarken/Stockholm/aik_solna_stockholm.gif",
  "SIRIUS": "https://upload.wikimedia.org/wikipedia/en/c/cf/IK_Sirius_logo.svg",
  "HÄCKEN": "https://klubbmarken.com/Klubbmarken/Goteborg/hacken,_BK_nytt_marke_goteborg.gif",
  "ELFSBORG": "https://klubbmarken.com/Klubbmarken/Vastergotland/elfsborg,_if_1904_boras_vastergotland.gif",
  "MALMÖ": "https://klubbmarken.com/Klubbmarken/Skane/Malmo_FF_skane.gif",
  "HAMMARBY": "https://klubbmarken.com/Klubbmarken/Stockholm/Hammarby_IF_stockholm.png",
  "DJURGÅRDEN": "https://klubbmarken.com/Klubbmarken/Stockholm/djurgardens_if_stockholm.gif",
  "VÄSTERÅS": "https://klubbmarken.com/Klubbmarken/Vastmanland/vasteras_sk_vastmanland.gif",
  "ÖRGRYTE": "https://klubbmarken.com/Klubbmarken/Goteborg/orgryte_is_goteborg.png",
  "DEGERFORS": "https://klubbmarken.com/Klubbmarken/Varmland/degerfors_if_varmland.png",
  "MJÄLLBY": "https://klubbmarken.com/Klubbmarken/Blekinge/mjallby-aif_solvesborg_blekinge.gif",
  "BP": "https://klubbmarken.com/Klubbmarken/Stockholm/brommapojkarna,%20if%20stockholm.png",
  "HALMSTAD": "https://klubbmarken.com/Klubbmarken/Halland/halmstads_bk_1914_halmstad_halland.gif",
  "GÖTEBORG": "https://klubbmarken.com/Klubbmarken/Goteborg/goteborg,%20ifk%20ny.gif",
  "KALMAR": "https://klubbmarken.com/Klubbmarken/Smaland/kalmar_ff_1919_smaland.gif",
  "GAIS": "https://klubbmarken.com/Klubbmarken/Goteborg/gais_goteborg.gif"
};

const getLogo = (name: string) => {
  let normalized = name.toUpperCase().trim();
  // Strip common prefixes/suffixes from SVT names to match TEAM_LOGOS keys
  normalized = normalized.replace(/^(IK|IFK|BK|IF|FF|AIK)\s+/, "");
  normalized = normalized.replace(/\s+(IK|IFK|BK|IF|FF|AIF)$/, "");
  
  // Special case for AIK because we stripped it above if it was a prefix
  if (name.toUpperCase().includes("AIK")) normalized = "AIK";
  // Special cases for common SVT abbreviations
  if (normalized === "BROMMAPOJKARNA") normalized = "BP";
  if (normalized === "HÄCKEN") normalized = "HÄCKEN";
  
  const logoUrl = TEAM_LOGOS[normalized];
  return logoUrl || `https://avatar.vercel.sh/${normalized}.svg?text=${normalized.substring(0,2)}`;
};

export default function App() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [teams, setTeams] = useState<TeamData[]>([]);
  const [rawText, setRawText] = useState<string>("");

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/allsvenskan");
      const json: SvtResponse = await response.json();
      const text = json.data.subPages[0].altText;
      setRawText(text);
      await parseWithAI(text);
    } catch (err) {
      console.error(err);
      setError("Kunde inte hämta data från SVT. Försök igen senare.");
      setLoading(false);
    }
  };

  const parseWithAI = async (text: string) => {
    try {
      const prompt = `Parsa följande Allsvenska tabell från SVT Text TV till ett JSON-array.
      Extrahera fälten: rank (integer), name (string), played (integer), won (integer), drawn (integer), lost (integer), goalDiff (string, t.ex. '9-1'), points (integer).
      
      Tabell:
      ${text}
      
      Returera ENDAST ett JSON-array av objekt.`;

      const result = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                rank: { type: Type.INTEGER },
                name: { type: Type.STRING },
                played: { type: Type.INTEGER },
                won: { type: Type.INTEGER },
                drawn: { type: Type.INTEGER },
                lost: { type: Type.INTEGER },
                goalDiff: { type: Type.STRING },
                points: { type: Type.INTEGER },
              },
              required: ["rank", "name", "played", "won", "drawn", "lost", "goalDiff", "points"],
            },
          },
        },
      });

      const parsed: Array<any> = JSON.parse(result.text || "[]");
      
      const processedTeams: TeamData[] = parsed.map((t) => ({
        ...t,
        ppm: t.played > 0 ? t.points / t.played : 0,
      }));

      setTeams(processedTeams);
      setLoading(false);
    } catch (err) {
      console.error("AI Parsing error:", err);
      setError("Gick inte att analysera tabellen. Försök igen.");
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const sortedTeams = useMemo(() => {
    return [...teams].sort((a, b) => a.rank - b.rank);
  }, [teams]);

  // Visualization logic
  // We want to group teams by PPM and then sort them by rank within each group.
  // Actually, the request says "Hamnar några lag på samma poäng per match så placeras det lag med högst tabellposition överst".
  // This means for a fixed X (PPM), the Y-order is determined by rank.
  
  const groupedTeams = useMemo(() => {
    if (teams.length === 0) return [];
    
    // Sort by PPM descending, then rank ascending
    const sorted = [...teams].sort((a, b) => {
      if (b.ppm !== a.ppm) return b.ppm - a.ppm;
      return a.rank - b.rank;
    });

    // To handle stacking, we map each team to a group based on rounded PPM (to handle float precision issues if any, though usually points/played is standard)
    // Actually, poäng/match can be 0, 1, 1.5, 2, 3 etc. 
    // Let's use a tolerance or just the exact value if they are truly identical.
    
    const groups: { [key: number]: TeamData[] } = {};
    sorted.forEach(team => {
      const key = Math.round(team.ppm * 100) / 100;
      if (!groups[key]) groups[key] = [];
      groups[key].push(team);
    });

    return sorted;
  }, [teams]);

  // Calculate scaling and stacking index for each team
  const { teamsWithPosition, minPPM, maxPPM } = useMemo(() => {
    if (teams.length === 0) return { teamsWithPosition: [], minPPM: 0, maxPPM: 3 };

    const ppms = teams.map(t => t.ppm);
    const min = Math.min(...ppms);
    const max = Math.max(...ppms);
    const range = max - min || 1; // Avoid division by zero

    // Calculate initial positions
    const teamsWithLeft = teams.map(team => ({
      ...team,
      left: 3 + ((team.ppm - min) / range) * 94
    }));

    // Sort by left position to properly detect overlaps
    const sortedByLeft = [...teamsWithLeft].sort((a, b) => a.left - b.left);

    // Collision detection and clustering
    // A logo is ~40px wide. On a typical screen of 1200px, 40px is ~3.3%.
    // To be safe and handle the translate-x-1/2, let's use a 5% threshold.
    const overlapThreshold = 5.0; 
    const clusters: (typeof teamsWithLeft)[] = [];
    let currentCluster: typeof teamsWithLeft = [];

    sortedByLeft.forEach((team, idx) => {
      if (idx === 0) {
        currentCluster.push(team);
      } else {
        const prevTeam = sortedByLeft[idx - 1];
        if (team.left - prevTeam.left < overlapThreshold) {
          currentCluster.push(team);
        } else {
          clusters.push([...currentCluster]);
          currentCluster = [team];
        }
      }
    });
    if (currentCluster.length > 0) {
      clusters.push(currentCluster);
    }

    // Assign stackIndex within each cluster (highest rank on top)
    const finalTeams: (typeof teamsWithLeft & { stackIndex: number })[] = [];
    clusters.forEach(cluster => {
      // Rank 1 should be on top (highest stackIndex)
      const sortedCluster = [...cluster].sort((a, b) => a.rank - b.rank);
      cluster.forEach(team => {
        const indexInGroup = sortedCluster.findIndex(t => t.name === team.name);
        const stackIndex = sortedCluster.length - 1 - indexInGroup;
        finalTeams.push({ ...team, stackIndex });
      });
    });

    return { teamsWithPosition: finalTeams, minPPM: min, maxPPM: max };
  }, [teams]);

  return (
    <div className="min-h-screen bg-white text-ink font-sans selection:bg-accent selection:text-ink">
      <div className="max-w-[1600px] mx-auto px-6 md:px-[60px] pt-10 pb-20">
        <main className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-16 items-start">
          {/* Left Column: Header + Visualization */}
          <div className="flex flex-col w-full min-w-0">
            <header className="flex flex-col lg:flex-row lg:items-start justify-between gap-6 mb-4 px-0 w-full">
              <div className="flex flex-col">
                <h2 className="font-serif italic text-lg opacity-60 mb-1">
                  Allsvenskan Analytic Engine
                </h2>
                <div className="flex flex-col md:flex-row items-start gap-x-8 gap-y-2">
                  <h1 className="text-[60px] md:text-[120px] font-black tracking-[-0.05em] uppercase m-0 leading-none">
                    Relativ position
                  </h1>
                  <div className="flex flex-col font-mono text-[11px] border-l-2 border-ink/10 pl-16 pt-2 min-w-[320px]">
                    <div className="uppercase tracking-[0.1em] font-bold">
                      Säsong 2026/LIVE
                    </div>
                    <div className="opacity-60 mb-2">
                      SVT TEXT / {new Date().toLocaleTimeString()}
                    </div>
                    <button 
                      onClick={fetchData}
                      disabled={loading}
                      className="flex items-center gap-2 bg-ink text-bg hover:bg-accent hover:text-ink disabled:opacity-50 px-3 py-1.5 text-[10px] font-black uppercase transition-all active:scale-95 w-fit"
                    >
                      <RefreshCcw className={cn("w-3 h-3", loading && "animate-spin")} />
                      {loading ? "Syncing..." : "Sync Feed"}
                    </button>
                  </div>
                </div>
              </div>
            </header>

            {error && (
              <div className="bg-red-600 text-white p-4 font-bold text-sm my-8 flex items-center gap-3">
                <Info className="w-5 h-5 flex-shrink-0" />
                <p>{error}</p>
              </div>
            )}

            {loading ? (
              <div className="flex flex-col items-center justify-center py-32 space-y-4">
                <Loader2 className="w-12 h-12 text-ink animate-spin" />
                <p className="font-serif italic opacity-60">Parsing raw data stream...</p>
              </div>
            ) : (
              <div className="flex flex-col w-full items-stretch relative">
                {/* Lines on top - z-40 to be above the team nodes (z-10) and hovers (z-50) */}
                <div className="absolute top-4 left-0 w-full h-[1px] bg-ink z-40" />
                <div className="absolute bottom-[52px] left-0 w-full h-[1px] bg-ink z-40" />

                <section className="relative py-12 min-h-[150px] flex flex-col-reverse w-full">
                  <div className="plot-area relative h-[280px] w-full">
                    {/* Team Nodes */}
                    {teamsWithPosition.map((team, idx) => (
                      <motion.div
                        key={team.name}
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ delay: idx * 0.01 }}
                        className="absolute group z-10 -translate-x-1/2"
                        style={{
                          left: `${team.left}%`,
                          bottom: `${team.stackIndex * 60 + 4}px`
                        }}
                      >
                        <div className="flex flex-col items-center relative">
                          <div className={cn(
                            "relative bg-white p-2 transition-all cursor-default overflow-visible z-10",
                            team.name.toUpperCase().includes("SIRIUS") 
                              ? "scale-[3] group-hover:scale-[3.3]" 
                              : "group-hover:scale-110"
                          )}>
                            <img 
                              src={getLogo(team.name)} 
                              alt={team.name}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 object-contain"
                            />
                          </div>
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center pointer-events-none absolute -top-16 z-50">
                            <span className="bg-ink text-bg px-2 py-0.5 text-[9px] font-black uppercase tracking-wider mb-1 whitespace-nowrap">
                              #{team.rank} {team.name}
                            </span>
                            <span className="bg-accent text-ink px-2 py-0.5 text-[10px] font-mono font-bold">
                              {team.ppm.toFixed(2)} PPM
                            </span>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                </section>
                
                <div className="mt-8 opacity-50 text-[10px] uppercase tracking-[0.2em] font-medium flex items-center gap-4">
                   X-AXEL: POÄNG PER MATCH / SYSTEM VERSION 2.4.0
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Sidebar Table */}
          {!loading && (
            <aside className="lg:border-l lg:border-ink/10 lg:pl-10 flex flex-col gap-12">
              <div className="stat-box">
                <div className="text-[11px] uppercase tracking-[0.1em] opacity-50 mb-4 font-bold border-b border-ink/10 pb-2">
                  TABELL
                </div>
                <table className="w-full text-xs border-collapse table-fixed">
                  <thead>
                    <tr className="font-serif italic opacity-50">
                      <th className="text-left py-2 font-normal w-[50%]">LAG</th>
                      <th className="text-right py-2 font-normal w-[12%] pr-[5%]">M</th>
                      <th className="text-right py-2 font-normal w-[20%] pr-[5%]">+/-</th>
                      <th className="text-right py-2 font-normal w-[18%]">P</th>
                    </tr>
                  </thead>
                  <tbody className="">
                    {sortedTeams.slice(0, 16).map((team) => (
                      <tr key={team.name} className="hover:bg-ink/5 transition-colors group">
                        <td className="py-2 pr-2 font-bold uppercase truncate">
                          <div className="flex items-center gap-3">
                            <img 
                              src={getLogo(team.name)} 
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-5 h-5 object-contain transition-transform group-hover:scale-125"
                            />
                            {team.name}
                          </div>
                        </td>
                        <td className="py-2 text-right font-mono opacity-60 pr-[5%]">{team.played}</td>
                        <td className="py-2 text-right font-mono opacity-60 pr-[5%]">{team.goalDiff}</td>
                        <td className="py-2 text-right font-bold">{team.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </aside>
          )}
        </main>
      </div>
    </div>
  );
}
