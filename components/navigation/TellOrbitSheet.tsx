"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Camera, ChevronRight, Droplet, Dumbbell, Mic, SquareCheckBig } from "lucide-react";
import Sheet, { useSheetControls } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import { WATER_UPDATED, changeWater } from "@/components/dashboard/WaterCard";
import { WATER_STEP_ML } from "@/lib/health/water";
import { handToOrbit } from "@/lib/orbit/handoff";
import { haptic } from "@/lib/ui/haptics";
import { OPEN_WORKOUT_LOGGER_EVENT } from "@/lib/workouts/openLogger";
import { todayString } from "@/lib/utils";

/** The longest message the Orbit chat accepts. */
const MAX_LENGTH = 4000;

const EXAMPLES: Record<string, string> = {
  diet: "I had a bowl of poha for breakfast",
  workout: "Did a 30 minute run",
  tasks: "Remind me to pay the rent tomorrow",
};
const ALWAYS = ["2 rotis, dal and curd for lunch, and 2 glasses of water", "What should I eat for dinner?"];

/** Orbit's button in the bottom bar opens this: say it in one go, or tap one of the four shortcuts. */
export default function TellOrbitSheet({ isOpen, onClose, pathname }: { isOpen: boolean; onClose: () => void; pathname: string }) {
  if (!isOpen) return null;
  return (
    <Sheet title="What did you do?" hideHeader onClose={onClose} bodyClassName="tell">
      <TellBody onClose={onClose} pathname={pathname} />
    </Sheet>
  );
}

function TellBody({ onClose, pathname }: { onClose: () => void; pathname: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const { releaseHistory } = useSheetControls();
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const own = EXAMPLES[pathname.split("/")[2] ?? ""];

  const go = (route: string) => {
    // The sheet owns a history entry; swap it for the page so Back returns to where the sheet was opened.
    releaseHistory();
    onClose();
    router.replace(route);
  };
  const send = (message: string) => {
    if (!message.trim()) return;
    haptic("tap");
    handToOrbit(message);
    go("/dashboard/orbit");
  };
  const addWater = async () => {
    if (adding) return;
    setAdding(true);
    const result = await changeWater(todayString(), WATER_STEP_ML);
    setAdding(false);
    if (!result.ok) { toast(result.msg, "error"); return; }
    haptic("success");
    window.dispatchEvent(new Event(WATER_UPDATED));
    toast(`${WATER_STEP_ML} ml of water added`);
    onClose();
  };

  return (
    <>
      <div className="tell-head">
        <OrbitHalo size={84} mood="listening" aria-hidden="true" />
        <h2>What did you do?</h2>
        <button type="button" className="tell-chat press" onClick={() => go("/dashboard/orbit")}>
          Chat<ChevronRight aria-hidden="true" />
        </button>
      </div>
      <form className="tell-box" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <textarea
          data-autofocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); }
          }}
          maxLength={MAX_LENGTH}
          enterKeyHint="send"
          aria-label="Tell Orbit what you did"
          placeholder="Meals, a workout, water, tasks. All in one go."
        />
        <div>
          <button type="button" className="tell-mic press" aria-label="Log a meal by voice" onClick={() => go("/dashboard/diet?action=voice")}>
            <Mic aria-hidden="true" />
          </button>
          <button type="submit" className="tell-send press" aria-label="Send to Orbit" disabled={!text.trim()}>
            <ArrowUp aria-hidden="true" />
          </button>
        </div>
      </form>
      <ul className="tell-eg" aria-label="Examples">
        {(own ? [own, ...ALWAYS] : ALWAYS).map((line) => (
          <li key={line}>
            <button type="button" onClick={() => setText(line)}>{line}</button>
          </li>
        ))}
      </ul>
      <div className="tell-quick">
        <button type="button" className="press" onClick={() => go("/dashboard/diet?action=scan")}><Camera aria-hidden="true" />Scan</button>
        <button
          type="button" className="press"
          onClick={() => { window.dispatchEvent(new CustomEvent(OPEN_WORKOUT_LOGGER_EVENT)); go("/dashboard/workout"); }}
        ><Dumbbell aria-hidden="true" />Workout</button>
        <button type="button" className="press" disabled={adding} onClick={addWater}><Droplet aria-hidden="true" />Water</button>
        <button type="button" className="press" onClick={() => go("/dashboard/tasks?action=new")}><SquareCheckBig aria-hidden="true" />Task</button>
      </div>
    </>
  );
}
