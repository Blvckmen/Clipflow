import { redirect } from "next/navigation";
import { currentUser, signInPath } from "../auth";
import { TeamReview } from "./team-review";
export const dynamic = "force-dynamic";

// Team review for clippers (app/team/team-review.tsx). Signed-out visitors sign in first and come back here.
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ w?: string; problem?: string }> }) {
  const { w, problem } = await searchParams;
  const user = await currentUser();
  if (!user) {
    const path = signInPath(), back = "/team" + (w ? "?w=" + encodeURIComponent(w) : "");
    if (path !== "/") redirect(path.includes("return_to=") ? path.replace(/return_to=[^&]*/, "return_to=" + encodeURIComponent(back)) : path + (path.includes("?") ? "&" : "?") + "return_to=" + encodeURIComponent(back));
  }
  return <TeamReview initialWorkspace={typeof w === "string" && w.length <= 200 ? w : null} problem={typeof problem === "string" ? problem.slice(0, 300) : null} />;
}
