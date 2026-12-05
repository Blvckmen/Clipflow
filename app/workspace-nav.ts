// The workspace's sections and pages (app/workspace.tsx): the sidebar, the page titles and the phone tab bar.
import { Clapperboard, Film, LayoutDashboard, Radio, Settings2 } from "lucide-react";
// Five sections, each a few pages shown as tabs: what's alike sits together. `view` is always a page name.
export const nav=[
 {name:"Home",icon:LayoutDashboard,pages:["Overview"]},
 {name:"Channels",icon:Radio,pages:["Streamers","Recordings"]},
 {name:"Clips",icon:Film,pages:["Clip library"]},
 {name:"Publishing",icon:Clapperboard,pages:["Publishing","Connections","Analytics"]},
 {name:"Settings",icon:Settings2,pages:["Settings"]},
];
export const pageLabel:Record<string,string>={Overview:"Home",Streamers:"Channels",Recordings:"Recordings","Clip library":"Library",Publishing:"Queue",Connections:"Accounts",Analytics:"Performance",Settings:"Clipping & posting"};
export const pageIntro:Record<string,string>={Overview:"What needs you, who's live and how posting is going.",Streamers:"The channels Clipflow watches, records and clips.",Recordings:"Whole streams saved on your worker PC. Watch them back and pick your own clips.","Clip library":"Every captured moment. Review, edit and post, or join the best into a montage.",Publishing:"Every post, from queue to published. Week shows when each one goes out, by day.",Connections:"The social accounts your clips post to.",Analytics:"How your clips do once they're posted.",Settings:"How new clips are made, how they look, and how they're posted."};
export const groupOf=(page:string)=>nav.find(g=>g.pages.includes(page))??nav[0];
// Phone tab bar: every section but Settings, which is under More.
export const mobileTabs=nav.filter(g=>g.name!=="Settings").map(g=>({name:g.name,short:g.name,icon:g.icon,pages:g.pages}));
