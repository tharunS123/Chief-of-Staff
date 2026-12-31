export type RenderCategory = 'Hub' | 'Character' | 'Specialist Sector';

export interface RenderAsset {
  id: string;
  agentName: string | null;
  src: string;
  imageUrl: string;
  cutoutUrl: string;
  title: string;
  subtitle: string;
  alt: string;
  accentHex: string;
  category: RenderCategory;
  isBuilding: boolean;
}

export const BOT_RENDER: RenderAsset = {
  id: 'agent-bot',
  agentName: null,
  src: '/renders/agent-bot.webp',
  imageUrl: '/renders/agent-bot.webp',
  cutoutUrl: '/renders/cutouts/agent-bot.webp',
  title: 'Colony Worker Bot',
  subtitle: 'Autonomous Specialist Unit',
  alt: '3D render of a cute rounded white ceramic worker robot with curved dark visor, glowing cyan eyes, and data chip backpack.',
  accentHex: '#38BDF8',
  category: 'Character',
  isBuilding: false,
};

export const CHIEF_OF_STAFF_RENDER: RenderAsset = {
  id: 'chief-of-staff',
  agentName: 'chief-of-staff',
  src: '/renders/chief-of-staff-lander.webp',
  imageUrl: '/renders/chief-of-staff-lander.webp',
  cutoutUrl: '/renders/cutouts/chief-of-staff-lander.webp',
  title: 'Chief of Staff Lander',
  subtitle: 'Central Command Hub · Sector 0',
  alt: '3D render of the spherical white ceramic Chief of Staff lander pod with purple glowing sensor dome, four hydraulic legs, boarding ramp, and satellite dish.',
  accentHex: '#A855F7',
  category: 'Hub',
  isBuilding: true,
};

export const AGENT_RENDERS: Record<string, RenderAsset> = {
  'chief-of-staff': CHIEF_OF_STAFF_RENDER,
  'ux-designer': {
    id: 'ux-designer',
    agentName: 'ux-designer',
    src: '/renders/ux-designer.webp',
    imageUrl: '/renders/ux-designer.webp',
    cutoutUrl: '/renders/cutouts/ux-designer.webp',
    title: 'UX Design Observatory',
    subtitle: 'Flows, States & Copy · Sector 1',
    alt: '3D render of the UX Designer observatory dome with cyan skylight, curved console, and glowing cyan holographic wireframe board.',
    accentHex: '#06B6D4',
    category: 'Specialist Sector',
    isBuilding: true,
  },
  'design-systems': {
    id: 'design-systems',
    agentName: 'design-systems',
    src: '/renders/design-systems.webp',
    imageUrl: '/renders/design-systems.webp',
    cutoutUrl: '/renders/cutouts/design-systems.webp',
    title: 'Design Systems Foundry',
    subtitle: 'Tokens & Patterns · Sector 2',
    alt: '3D render of the Design Systems hexagonal module with stacked matte color-coded token cubes, green glass swatch rack, and mini gantry arm.',
    accentHex: '#22C55E',
    category: 'Specialist Sector',
    isBuilding: true,
  },
  'systems-architect': {
    id: 'systems-architect',
    agentName: 'systems-architect',
    src: '/renders/systems-architect.webp',
    imageUrl: '/renders/systems-architect.webp',
    cutoutUrl: '/renders/cutouts/systems-architect.webp',
    title: 'Systems Architecture Relay',
    subtitle: 'Contracts & Boundaries · Sector 3',
    alt: '3D render of the Systems Architect octagonal blueprint dome with orange copper trim, lattice comms tower, solar fins, and orange dish.',
    accentHex: '#F97316',
    category: 'Specialist Sector',
    isBuilding: true,
  },
  'data-architect': {
    id: 'data-architect',
    agentName: 'data-architect',
    src: '/renders/data-architect.webp',
    imageUrl: '/renders/data-architect.webp',
    cutoutUrl: '/renders/cutouts/data-architect.webp',
    title: 'Data Architecture Silos',
    subtitle: 'Schemas & Retention · Sector 4',
    alt: '3D render of the Data Architect twin ceramic silo tanks with yellow domed caps, level gauges, pipe manifold, and compact pump pod.',
    accentHex: '#EAB308',
    category: 'Specialist Sector',
    isBuilding: true,
  },
  'frontend-developer': {
    id: 'frontend-developer',
    agentName: 'frontend-developer',
    src: '/renders/frontend-developer.webp',
    imageUrl: '/renders/frontend-developer.webp',
    cutoutUrl: '/renders/cutouts/frontend-developer.webp',
    title: 'Frontend Control Bay',
    subtitle: 'UI, State & Tests · Sector 5',
    alt: '3D render of the Frontend Developer rounded octagonal bay with curved glossy panoramic blue UI monitor, angled console deck, and stairs.',
    accentHex: '#3B82F6',
    category: 'Specialist Sector',
    isBuilding: true,
  },
  'swift-macos-engineer': {
    id: 'swift-macos-engineer',
    agentName: 'swift-macos-engineer',
    src: '/renders/swift-macos-engineer.webp',
    imageUrl: '/renders/swift-macos-engineer.webp',
    cutoutUrl: '/renders/cutouts/swift-macos-engineer.webp',
    title: 'Swift macOS Precision Rig',
    subtitle: 'Swift 6, AppKit & HUD · Sector 6',
    alt: '3D render of the Swift macOS Engineer four-post gantry frame with red rotary joints, articulated arm, and brushed aluminum workstation.',
    accentHex: '#EF4444',
    category: 'Specialist Sector',
    isBuilding: true,
  },
  'voice-ai-engineer': {
    id: 'voice-ai-engineer',
    agentName: 'voice-ai-engineer',
    src: '/renders/voice-ai-engineer.webp',
    imageUrl: '/renders/voice-ai-engineer.webp',
    cutoutUrl: '/renders/cutouts/voice-ai-engineer.webp',
    title: 'Voice AI Acoustic Studio',
    subtitle: 'ASR, VAD & TTS · Sector 7',
    alt: '3D render of the Voice AI Engineer white sound studio pod with parabolic pink acoustic dish, baffle fins, LED waveform bars, and mic mast.',
    accentHex: '#EC4899',
    category: 'Specialist Sector',
    isBuilding: true,
  },
  'privacy-engineer': {
    id: 'privacy-engineer',
    agentName: 'privacy-engineer',
    src: '/renders/privacy-engineer.webp',
    imageUrl: '/renders/privacy-engineer.webp',
    cutoutUrl: '/renders/cutouts/privacy-engineer.webp',
    title: 'Privacy Security Vault',
    subtitle: 'Redaction & Retention · Sector 8',
    alt: '3D render of the Privacy Engineer reinforced octagonal vault pod with circular graphite door, emerald glowing lock seal, and four shield beacons.',
    accentHex: '#10B981',
    category: 'Specialist Sector',
    isBuilding: true,
  },
};

export const ALL_RENDERS: ReadonlyArray<RenderAsset> = [
  CHIEF_OF_STAFF_RENDER,
  BOT_RENDER,
  AGENT_RENDERS['ux-designer']!,
  AGENT_RENDERS['design-systems']!,
  AGENT_RENDERS['systems-architect']!,
  AGENT_RENDERS['data-architect']!,
  AGENT_RENDERS['frontend-developer']!,
  AGENT_RENDERS['swift-macos-engineer']!,
  AGENT_RENDERS['voice-ai-engineer']!,
  AGENT_RENDERS['privacy-engineer']!,
];

export function getAgentRender(agentName: string): RenderAsset {
  return AGENT_RENDERS[agentName] ?? CHIEF_OF_STAFF_RENDER;
}

export function hasCustomAgentCutout(agentName: string): boolean {
  return Object.prototype.hasOwnProperty.call(AGENT_RENDERS, agentName);
}
