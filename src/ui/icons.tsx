import {
  Anchor, Anvil, Axe, Baby, Banknote, Beer, Bird, Bomb, Bone, Book, BookOpen, Bookmark, Bug, Building, Calendar,
  Castle, Cat, Church, Clapperboard, CircleQuestionMark, Clock, Cloud, CloudLightning, Coins, Compass, Crosshair, Crown, Dices, Dog,
  Drama, Droplet, Egg, Eye, Factory, Feather, Fence, File, FileText, Fish, Flag, FlaskConical, Flame, Flower, Folder,
  Footprints, Gavel, Gem, Ghost, Gift, Globe, Hammer, Handshake, Heart, Hourglass, House, Info, Key, Landmark, Leaf,
  Library, Lightbulb, Lock, Map, MapPin, Milestone, Moon, Mountain, MountainSnow, Orbit, Package, Pickaxe, Puzzle,
  Rabbit, Route, Sailboat, Scale, Scroll, ScrollText, Shell, Shield, Ship, Signpost, Skull, Snowflake, Sparkles, Sprout,
  Squirrel, Star, Store, Sun, Sword, Swords, Tag, Target, Telescope, Tent, Tornado, Tractor, TreePine, Trees,
  TriangleExclamationPoint, User, Users, Utensils, Wand, WandSparkles, Warehouse, WavesHorizontal, Wheat, Wine, Zap,
  type LucideIcon,
} from 'lucide-react';

/** Alle wählbaren Seitensymbole: Name → Zeichen. Der Name wird mit der Seite gespeichert. */
export const PAGE_ICONS: Record<string, LucideIcon> = {
  file: File, 'file-text': FileText, folder: Folder, book: Book, 'book-open': BookOpen, scroll: Scroll,
  'scroll-text': ScrollText, library: Library, bookmark: Bookmark, clapperboard: Clapperboard, tag: Tag, map: Map, 'map-pin': MapPin,
  compass: Compass, globe: Globe, route: Route, signpost: Signpost, milestone: Milestone, mountain: Mountain,
  'mountain-snow': MountainSnow, trees: Trees, 'tree-pine': TreePine, waves: WavesHorizontal, leaf: Leaf, flower: Flower,
  sprout: Sprout, wheat: Wheat, castle: Castle, church: Church, house: House, landmark: Landmark, tent: Tent,
  store: Store, building: Building, warehouse: Warehouse, factory: Factory, fence: Fence, tractor: Tractor,
  ship: Ship, sailboat: Sailboat, anchor: Anchor, crown: Crown, shield: Shield, sword: Sword, swords: Swords, axe: Axe,
  crosshair: Crosshair, target: Target, bomb: Bomb, wand: Wand, 'wand-sparkles': WandSparkles, sparkles: Sparkles,
  flame: Flame, droplet: Droplet, snowflake: Snowflake, zap: Zap, cloud: Cloud, 'cloud-lightning': CloudLightning,
  tornado: Tornado, sun: Sun, moon: Moon, star: Star, orbit: Orbit, telescope: Telescope, skull: Skull, ghost: Ghost,
  bone: Bone, bug: Bug, cat: Cat, dog: Dog, bird: Bird, fish: Fish, rabbit: Rabbit, squirrel: Squirrel, shell: Shell,
  egg: Egg, user: User, users: Users, baby: Baby, drama: Drama, heart: Heart, handshake: Handshake, gavel: Gavel,
  scale: Scale, gem: Gem, coins: Coins, banknote: Banknote, package: Package, gift: Gift, key: Key, lock: Lock,
  eye: Eye, feather: Feather, hammer: Hammer, anvil: Anvil, pickaxe: Pickaxe, flask: FlaskConical, beer: Beer,
  wine: Wine, utensils: Utensils, hourglass: Hourglass, clock: Clock, calendar: Calendar, dice: Dices, flag: Flag,
  footprints: Footprints, puzzle: Puzzle, lightbulb: Lightbulb, info: Info, warning: TriangleExclamationPoint,
  question: CircleQuestionMark,
};

export const ICON_NAMES = Object.keys(PAGE_ICONS);

export function PageIcon({ name, size = 16, className, strokeWidth = 1.75 }: { name: string; size?: number; className?: string; strokeWidth?: number }) {
  const Icon = PAGE_ICONS[name] ?? File;
  return <Icon size={size} strokeWidth={strokeWidth} className={className} aria-hidden />;
}
