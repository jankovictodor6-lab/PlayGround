// Pure game data, tuning values and small helpers.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const fmtMoney = (n) => '$' + Math.round(n).toLocaleString('en-US');
const fmtClock = (f) => {
  const total = 11 * 60 + Math.floor(clamp(f, 0, 1) * 12 * 60);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
};
let uidCounter = 1;
const uid = (p = 'id') => p + '_' + (uidCounter++) + '_' + Math.floor(Math.random() * 9999);

// Never rename this key: old saves must keep being found after updates.
const SAVE_KEY = 'sabor-e-cia-save-v1';
const SETTINGS_KEY = 'mini-restaurante-3d-settings-v1';

// Optional Supabase cloud saves (open-source alternative to Firebase).
// Create a free project at https://supabase.com, run the SQL from
// CLOUD_SAVE.md once and paste the Project URL and the public anon key below.
// Both values are safe to ship: row level security protects the table and the
// player's random sync code is the secret. Leave them empty to keep the game
// fully local. See CLOUD_SAVE.md for the full walkthrough.
const SUPABASE_URL = '';
const SUPABASE_ANON_KEY = '';
const GAME_NAME = 'Mini Restaurante 3D';
const DEFAULT_RESTAURANT_NAME = 'Mini Restaurante';
const MAX_RESTAURANT_NAME = 24;
// The player picks one of these concepts when opening the main restaurant or a
// new branch. Each concept changes the room's materials, sign and menu board,
// adds a few signature decorations and unlocks its own typical recipes.
const RESTAURANT_STYLES = [
  {
    id: 'classic', name: 'Casa Clássica', short: 'Padrão', icon: '🍽️', cuisine: 'classic',
    tagline: 'Madeira, tijolo e receitas caseiras',
    desc: 'O restaurante aconchegante de sempre, com móveis de madeira, paredes claras e um cardápio variado.',
    floor: 'checker',
    palette: {
      wall: '#f2e4c9', wallWarm: '#e5cfa9', trim: '#5c3a22', wood: '#b0713f',
      woodDark: '#4a2f1c', woodLight: '#d3a061', marble: '#f4ede0', seat: '#8f3f35',
      fabric: '#e2cba6', terracotta: '#c66a4d', brass: '#cfa255'
    },
    sign: {
      bg1: '#2c1d14', bg2: '#140d08', accent: '#c9a24a', title: '#ffe8b8',
      sub: '#e7bf7a', subtitle: 'C O Z I N H A   A R T E S A N A L'
    }
  },
  {
    id: 'japanese', name: 'Cozinha Japonesa', short: 'Japonesa', icon: '🍣', cuisine: 'japanese',
    tagline: 'Sushi, ramen e lanternas de papel',
    desc: 'Madeira escura, tatame, lanternas vermelhas e um balcão de sushi para uma casa japonesa acolhedora.',
    floor: 'tatami',
    palette: {
      wall: '#eae0c7', wallWarm: '#d4c4a1', trim: '#3a251c', wood: '#7a4a2c',
      woodDark: '#2c1a14', woodLight: '#b07a48', marble: '#dad0ba', seat: '#8a2f2c',
      fabric: '#b04a3d', terracotta: '#a6402f', brass: '#bd9149'
    },
    sign: {
      bg1: '#1c2a3a', bg2: '#0d141d', accent: '#b98a4a', title: '#fff0d2',
      sub: '#e8c07a', subtitle: 'C U L I N Á R I A   J A P O N E S A'
    }
  },
  {
    id: 'french', name: 'Bistrô Francês', short: 'Francesa', icon: '🥐', cuisine: 'french',
    tagline: 'Croissants, vinho e mármore',
    desc: 'Piso xadrez, toldo listrado, mármore no balcão e uma carta com clássicos de bistrô parisiense.',
    floor: 'bistro',
    palette: {
      wall: '#f5ebd9', wallWarm: '#e6d4b6', trim: '#283550', wood: '#a06940',
      woodDark: '#3f2c21', woodLight: '#cf9a5e', marble: '#f8f3e9', seat: '#2e4867',
      fabric: '#e6e9f0', terracotta: '#b25742', brass: '#cfa850'
    },
    sign: {
      bg1: '#1b2333', bg2: '#0d1119', accent: '#c9a24a', title: '#fff4dd',
      sub: '#e8cf9a', subtitle: 'C U I S I N E   F R A N Ç A I S E'
    }
  }
];
const DEFAULT_RESTAURANT_STYLE = 'classic';
const RESTAURANT_STYLE_BY_ID = Object.fromEntries(RESTAURANT_STYLES.map((s) => [s.id, s]));
const restaurantStyle = (id) => RESTAURANT_STYLE_BY_ID[id] || RESTAURANT_STYLE_BY_ID[DEFAULT_RESTAURANT_STYLE];
const dishCuisine = (dish) => dish?.cuisine || 'classic';
// Keeps the name safe for canvas text and localStorage while allowing accents.
const sanitizeRestaurantName = (value) => {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_RESTAURANT_NAME);
  return name || DEFAULT_RESTAURANT_NAME;
};
const ROOM = { minX: -12, maxX: 12, minZ: -10, maxZ: 12, wallH: 3.35 };
const DOOR = { x: 0, z: 11.15, outsideZ: 13.4 };
const PAY = { x: 3.3, z: -4.55 };
// Bar stools along the customer side of the service counter.
const COUNTER_STOOLS = [-3.8, -1.2, 1.4, 4.0].map((x) => ({ x, z: -4.6 }));
const KITCHEN = { minZ: -9.4, maxZ: -5.2 };
// Each kitchen annex adds a full 24 x 4.6 m strip behind the previous one,
// so the two purchasable stages take the work area from 1x to 3x.
const KITCHEN_DEPTH = 4.6;
// Depth of the machine rows: base kitchen and each kitchen annex. Keeping the
// rows on these lines leaves a real work aisle in front of every machine.
const KITCHEN_ROWS = [-8.3, -11.9, -16.1];
const KITCHEN_EXPANSIONS = [
  {
    level: 1, name: 'Anexo da Cozinha', icon: '🍳', cost: 3200,
    desc: 'Abre uma nova ala atrás da cozinha, com bancadas e espaço para mais máquinas.',
    unlocks: ['+5 espaços de máquina', 'Nova ala atrás da cozinha', 'Bancadas de apoio']
  },
  {
    level: 2, name: 'Cozinha Industrial', icon: '🏭', cost: 6800,
    desc: 'Uma terceira ala transforma a cozinha em uma operação industrial.',
    unlocks: ['+5 espaços de máquina', 'Terceira ala de trabalho', 'Ilha de apoio']
  }
];
const KITCHEN_EXPANSION_BY_LEVEL = Object.fromEntries(KITCHEN_EXPANSIONS.map((k) => [k.level, k]));

const DISHES = [
  { id: 'burger', name: 'Burger da casa', icon: '🍔', price: 18, time: 5.2, station: 'grill' },
  { id: 'pizza', name: 'Pizza margherita', icon: '🍕', price: 21, time: 6.2, station: 'oven' },
  { id: 'salad', name: 'Salada fresca', icon: '🥗', price: 15, time: 4.2, station: 'prep' },
  { id: 'cake', name: 'Bolo de cenoura', icon: '🍰', price: 13, time: 3.6, station: 'oven' },
  { id: 'coffee', name: 'Café coado', icon: '☕', price: 9, time: 2.8, station: 'coffee' },
  { id: 'drink', name: 'Limonada da casa', icon: '🍹', price: 12, time: 3.0, station: 'bar' },
  { id: 'sundae', name: 'Sundae de caramelo', icon: '🍨', price: 16, time: 3.6, station: 'dessert' },
  { id: 'steak', name: 'Picanha na brasa', icon: '🥩', price: 34, time: 8.4, station: 'grill' },
  { id: 'lasagna', name: 'Lasanha da nonna', icon: '🍝', price: 26, time: 7.4, station: 'oven' },
  { id: 'wrap', name: 'Wrap veggie', icon: '🌯', price: 17, time: 4.8, station: 'prep' },
  { id: 'cappuccino', name: 'Cappuccino cremoso', icon: '🥛', price: 12, time: 3.2, station: 'coffee' },
  { id: 'smoothie', name: 'Smoothie tropical', icon: '🥤', price: 14, time: 3.2, station: 'bar' },
  { id: 'brownie', name: 'Brownie com sorvete', icon: '🍫', price: 20, time: 4.4, station: 'dessert' },
  { id: 'chicken', name: 'Frango grill', icon: '🍗', price: 25, time: 7.2, station: 'grill' },
  { id: 'ribs', name: 'Costelinhas BBQ', icon: '🍖', price: 38, time: 9.2, station: 'grill' },
  { id: 'risotto', name: 'Risoto de cogumelos', icon: '🍄', price: 29, time: 7.8, station: 'oven' },
  { id: 'gnocchi', name: 'Nhoque ao pesto', icon: '🥔', price: 24, time: 6.8, station: 'oven' },
  { id: 'ceviche', name: 'Ceviche cítrico', icon: '🐟', price: 27, time: 5.6, station: 'prep' },
  { id: 'mojito', name: 'Mojito de hortelã', icon: '🍸', price: 18, time: 3.8, station: 'bar' },
  { id: 'tea', name: 'Chá gelado', icon: '🧋', price: 10, time: 2.6, station: 'bar' },
  { id: 'latte', name: 'Latte caramelado', icon: '☕', price: 15, time: 3.6, station: 'coffee' },
  { id: 'tiramisu', name: 'Tiramisu', icon: '🍰', price: 23, time: 4.8, station: 'dessert' },
  { id: 'acai', name: 'Açaí na tigela', icon: '🫐', price: 19, time: 4.0, station: 'dessert' },
  // Typical Japanese recipes. They only appear on the menu of a Japanese house.
  { id: 'ramen', name: 'Ramen da casa', icon: '🍜', price: 28, time: 7.2, station: 'oven', cuisine: 'japanese' },
  { id: 'yakitori', name: 'Yakitori na brasa', icon: '🍢', price: 22, time: 5.6, station: 'grill', cuisine: 'japanese' },
  { id: 'onigiri', name: 'Onigiri de salmão', icon: '🍙', price: 14, time: 3.4, station: 'prep', cuisine: 'japanese' },
  { id: 'tempura', name: 'Tempura crocante', icon: '🍤', price: 25, time: 6.2, station: 'grill', cuisine: 'japanese' },
  { id: 'sushi', name: 'Sushi do balcão', icon: '🍣', price: 30, time: 5.4, station: 'prep', cuisine: 'japanese' },
  { id: 'matcha', name: 'Matcha latte', icon: '🍵', price: 14, time: 3.4, station: 'coffee', cuisine: 'japanese' },
  { id: 'mochi', name: 'Mochi de morango', icon: '🍡', price: 17, time: 3.8, station: 'dessert', cuisine: 'japanese' },
  { id: 'sake', name: 'Saquê gelado', icon: '🍶', price: 19, time: 3.0, station: 'bar', cuisine: 'japanese' },
  { id: 'wagyu', name: 'Wagyu teppan', icon: '🥩', price: 42, time: 9.0, station: 'grill', cuisine: 'japanese' },
  { id: 'katsuCurry', name: 'Katsu curry', icon: '🍛', price: 32, time: 8.2, station: 'grill', cuisine: 'japanese' },
  { id: 'gyoza', name: 'Gyoza na chapa', icon: '🥟', price: 19, time: 4.8, station: 'grill', cuisine: 'japanese' },
  { id: 'udon', name: 'Udon em caldo', icon: '🍜', price: 26, time: 6.8, station: 'oven', cuisine: 'japanese' },
  { id: 'okonomiyaki', name: 'Okonomiyaki', icon: '🥞', price: 24, time: 6.2, station: 'prep', cuisine: 'japanese' },
  { id: 'takoyaki', name: 'Takoyaki', icon: '🐙', price: 21, time: 5.2, station: 'prep', cuisine: 'japanese' },
  { id: 'dorayaki', name: 'Dorayaki', icon: '🥞', price: 16, time: 3.6, station: 'dessert', cuisine: 'japanese' },
  // Typical French recipes. They only appear on the menu of a French bistro.
  { id: 'croissant', name: 'Croissant amanteigado', icon: '🥐', price: 12, time: 3.2, station: 'oven', cuisine: 'french' },
  { id: 'croque', name: 'Croque monsieur', icon: '🥪', price: 20, time: 5.2, station: 'grill', cuisine: 'french' },
  { id: 'quiche', name: 'Quiche lorraine', icon: '🥧', price: 22, time: 6.0, station: 'oven', cuisine: 'french' },
  { id: 'ratatouille', name: 'Ratatouille provençal', icon: '🍆', price: 24, time: 6.8, station: 'oven', cuisine: 'french' },
  { id: 'steakFrites', name: 'Steak frites', icon: '🥩', price: 34, time: 8.4, station: 'grill', cuisine: 'french' },
  { id: 'cremeBrulee', name: 'Crème brûlée', icon: '🍮', price: 21, time: 4.4, station: 'dessert', cuisine: 'french' },
  { id: 'macarons', name: 'Macarons de Paris', icon: '🧁', price: 15, time: 3.4, station: 'dessert', cuisine: 'french' },
  { id: 'vinRouge', name: 'Vin rouge da casa', icon: '🍷', price: 22, time: 3.0, station: 'bar', cuisine: 'french' },
  { id: 'cafeAuLait', name: 'Café au lait', icon: '🥛', price: 11, time: 3.0, station: 'coffee', cuisine: 'french' },
  { id: 'soupeOignon', name: "Soupe à l'oignon", icon: '🧅', price: 23, time: 6.4, station: 'oven', cuisine: 'french' },
  { id: 'boeufBourguignon', name: 'Bœuf bourguignon', icon: '🍲', price: 38, time: 9.2, station: 'oven', cuisine: 'french' },
  { id: 'confitCanard', name: 'Confit de canard', icon: '🍗', price: 39, time: 8.6, station: 'grill', cuisine: 'french' },
  { id: 'saladeNicoise', name: 'Salade niçoise', icon: '🥗', price: 26, time: 5.4, station: 'prep', cuisine: 'french' },
  { id: 'tarteTatin', name: 'Tarte Tatin', icon: '🥧', price: 22, time: 4.6, station: 'dessert', cuisine: 'french' },
  { id: 'eclair', name: 'Éclair au chocolat', icon: '🍫', price: 18, time: 3.8, station: 'dessert', cuisine: 'french' }
];
const DISH_BY_ID = Object.fromEntries(DISHES.map((d) => [d.id, d]));
const dishesForStyle = (styleId) => {
  const cuisine = restaurantStyle(styleId).cuisine;
  return DISHES.filter((d) => dishCuisine(d) === cuisine);
};

// Per-dish price tiers chosen by the player in Gerenciar -> Cardápio.
// Level 0 keeps the base price; each step raises revenue. Customers compare
// the chosen tier with the restaurant's stars: 1★ expects the base price and
// 5★ accepts the maximum tier. Charging above the star level makes guests
// favour cheaper recipes and leaves them less satisfied.
const PRICE_LEVELS = [1, 1.1, 1.2, 1.35, 1.5];

/* Machines are the heart of the kitchen: each one only prepares the recipes
   that belong to it. Place them and then pick which recipes go on the menu. */
const MACHINES = {
  grill: {
    id: 'grill', name: 'Grelha', icon: '🔥', cost: 340, cat: 'machines', zone: 'kitchen',
    desc: 'Chapa quente para burgers e carnes suculentas.', tag: 'Burger · Picanha', rep: 0.8
  },
  oven: {
    id: 'oven', name: 'Forno a lenha', icon: '🍕', cost: 460, cat: 'machines', zone: 'kitchen',
    desc: 'Assa pizzas, bolos e lasanhas com sabor de casa.', tag: 'Pizza · Bolo · Lasanha', rep: 0.9
  },
  prep: {
    id: 'prep', name: 'Ilha de preparo', icon: '🥗', cost: 260, cat: 'machines', zone: 'kitchen',
    desc: 'Bancada fresca para saladas e wraps.', tag: 'Salada · Wrap', rep: 0.5
  },
  coffee: {
    id: 'coffee', name: 'Cafeteira', icon: '☕', cost: 220, cat: 'machines', zone: 'kitchen',
    desc: 'Café passado na hora e cappuccinos cremosos.', tag: 'Café · Cappuccino', rep: 0.4
  },
  bar: {
    id: 'bar', name: 'Bar de drinks', icon: '🍹', cost: 680, cat: 'machines', zone: 'expansion',
    desc: 'Balcão com frutas e gelo para limonadas e smoothies.', tag: 'Limonada · Smoothie', rep: 0.7,
    expansion: 2
  },
  dessert: {
    id: 'dessert', name: 'Ilha de sobremesas', icon: '🍨', cost: 820, cat: 'machines', zone: 'expansion',
    desc: 'Vitrine refrigerada para sundaes e brownies.', tag: 'Sundae · Brownie', rep: 0.8,
    expansion: 3
  }
};
const STATION_TYPES = Object.keys(MACHINES);
const isStationType = (type) => STATION_TYPES.includes(type);
const stationName = (id) => MACHINES[id]?.name || 'máquina';

const BUILD_ITEMS = {
  table: {
    id: 'table', name: 'Mesa de 4 lugares', icon: '🍽️', cost: 140, cat: 'dining',
    desc: 'Adiciona 4 lugares e deixa o salão mais aconchegante.', tag: '+4 lugares', rep: 1.2, zone: 'dining'
  },
  table2: {
    id: 'table2', name: 'Mesa de 2 lugares', icon: '🍽️', cost: 90, cat: 'dining',
    desc: 'Mesa compacta e aconchegante para casais. Ocupa menos espaço no salão.', tag: '+2 lugares', rep: 0.8, zone: 'dining'
  },
  table6: {
    id: 'table6', name: 'Mesa de 6 lugares', icon: '🍽️', cost: 230, cat: 'dining',
    desc: 'Mesa grande para grupos e famílias, com seis lugares ao redor.', tag: '+6 lugares', rep: 1.6, zone: 'dining'
  },
  ...MACHINES,
  plant: {
    id: 'plant', name: 'Vaso de planta', icon: '🪴', cost: 70, cat: 'decor',
    desc: 'Charme natural: aumenta a satisfação e as gorjetas.', tag: '+charme', rep: 1.4, zone: 'decor'
  },
  lamp: {
    id: 'lamp', name: 'Luminária de pé', icon: '💡', cost: 90, cat: 'decor',
    desc: 'Luz quente e acolhedora para o salão.', tag: '+charme', rep: 1.1, zone: 'decor'
  },
  // Theme decorations: each concept has its own signature pieces. They only
  // appear in the build catalog while that restaurant style is active.
  torii: {
    id: 'torii', name: 'Portal torii', icon: '⛩️', cost: 380, cat: 'decor',
    desc: 'Um portal vermelho de entrada que dá personalidade à casa japonesa.', tag: '+charme', rep: 1.7,
    zone: 'decor', style: 'japanese'
  },
  paperLantern: {
    id: 'paperLantern', name: 'Lanterna de papel', icon: '🏮', cost: 170, cat: 'decor',
    desc: 'Lanterna andon com luz suave para receber os convidados.', tag: '+charme', rep: 1.2,
    zone: 'decor', style: 'japanese'
  },
  zenGarden: {
    id: 'zenGarden', name: 'Jardim zen', icon: '🪨', cost: 460, cat: 'decor',
    desc: 'Areia raked, pedras e musgo criam um canto de calma no salão.', tag: '+charme', rep: 1.8,
    zone: 'decor', style: 'japanese'
  },
  flowerCart: {
    id: 'flowerCart', name: 'Carrinho de flores', icon: '💐', cost: 300, cat: 'decor',
    desc: 'Flores frescas em um carrinho de madeira para um toque parisiense.', tag: '+charme', rep: 1.3,
    zone: 'decor', style: 'french'
  },
  cheeseTrolley: {
    id: 'cheeseTrolley', name: 'Carrinho de queijos', icon: '🧀', cost: 540, cat: 'decor',
    desc: 'Queijos curados e uma tábua de mármore para o serviço à francesa.', tag: '+charme', rep: 1.9,
    zone: 'decor', style: 'french'
  },
  bistroAwning: {
    id: 'bistroAwning', name: 'Toldo de bistrô', icon: '🎪', cost: 420, cat: 'decor',
    desc: 'Toldo listrado azul e creme que transporta o salão para Paris.', tag: '+charme', rep: 1.5,
    zone: 'decor', style: 'french'
  },
  bench: {
    id: 'bench', name: 'Banco de espera', icon: '🪑', cost: 160, cat: 'special',
    desc: 'Um banco acolchoado para receber quem espera por mesa.', tag: '+charme', rep: 0.9,
    zone: 'decor', expansion: 1
  },
  fountain: {
    id: 'fountain', name: 'Fonte de jardim', icon: '⛲', cost: 320, cat: 'special',
    desc: 'Água corrente e pedra clara trazem calma para a varanda.', tag: '+charme', rep: 1.6,
    zone: 'decor', expansion: 1
  },
  piano: {
    id: 'piano', name: 'Piano de salão', icon: '🎹', cost: 780, cat: 'special',
    desc: 'Música ao vivo discreta para noites mais sofisticadas.', tag: '+charme', rep: 2.0,
    zone: 'decor', expansion: 2
  },
  aquarium: {
    id: 'aquarium', name: 'Aquário iluminado', icon: '🐠', cost: 560, cat: 'special',
    desc: 'Luz azul e peixinhos deixam o salão jardim inesquecível.', tag: '+charme', rep: 1.8,
    zone: 'decor', expansion: 2
  },
  fireplace: {
    id: 'fireplace', name: 'Lareira aconchegante', icon: '🔥', cost: 900, cat: 'special',
    desc: 'Fogo baixo e pedra quente para as noites no terraço.', tag: '+charme', rep: 2.2,
    zone: 'decor', expansion: 3
  },
  wineRack: {
    id: 'wineRack', name: 'Adega de vinhos', icon: '🍷', cost: 640, cat: 'special',
    desc: 'Garrafas selecionadas para acompanhar o menu premium.', tag: '+charme', rep: 1.7,
    zone: 'decor', expansion: 3
  },
  chandelier: {
    id: 'chandelier', name: 'Lustre de cristal', icon: '💎', cost: 760, cat: 'special',
    desc: 'Um lustre imponente para o salão nobre brilhar nas noites especiais.', tag: '+charme', rep: 2.4,
    zone: 'decor', expansion: 4
  },
  gazebo: {
    id: 'gazebo', name: 'Coreto do jardim', icon: '⛺', cost: 880, cat: 'special',
    desc: 'Um coreto de madeira na praça externa, perfeito para receber ao ar livre.', tag: '+charme', rep: 2.6,
    zone: 'decor', expansion: 5
  }
};
const DEFAULT_MENU = { burger: true, pizza: true, salad: false, cake: false, coffee: false, drink: false, sundae: false };
// Each concept starts with its two signature recipes enabled, one for the
// starting grill and one for the starting oven. The rest unlocks with stars.
const DEFAULT_MENU_BY_STYLE = {
  classic: DEFAULT_MENU,
  japanese: { ramen: true, yakitori: true },
  french: { croissant: true, croque: true }
};
const defaultMenuForStyle = (styleId) => DEFAULT_MENU_BY_STYLE[restaurantStyle(styleId).id] || DEFAULT_MENU;

const UPGRADES = {
  speed: {
    id: 'speed', name: 'Cozinha Turbo', icon: '🔥', desc: 'Reduz o tempo de preparo dos pratos.',
    max: 5, base: 260, effect: (l) => 1 - l * 0.1, effectText: (l) => `-${l * 10}% tempo`
  },
  price: {
    id: 'price', name: 'Menu Premium', icon: '📜', desc: 'Pratos mais elaborados valem mais.',
    max: 5, base: 300, effect: (l) => 1 + l * 0.12, effectText: (l) => `+${l * 12}% valor`
  },
  marketing: {
    id: 'marketing', name: 'Marketing de bairro', icon: '📣', desc: 'Atrai mais clientes para cada dia.',
    max: 5, base: 220, effect: (l) => 1 + l * 0.15, effectText: (l) => `+${l * 15}% clientes`
  }
};

const STAFF_DEFS = {
  waiter: {
    id: 'waiter', name: 'Garçom', icon: '🤵', cost: 170, salary: 35, max: 3,
    desc: 'Serve pratos prontos, limpa mesas e ajuda a tirar pedidos. Salário maior acelera o serviço.', speed: 2.45
  },
  cook: {
    id: 'cook', name: 'Cozinheiro', icon: '👨‍🍳', cost: 240, salary: 55, max: 3,
    desc: 'Prepara pedidos 18% mais rápido e mantém a cozinha fluindo. Salário maior acelera o preparo.', speed: 2.3
  },
  host: {
    id: 'host', name: 'Recepcionista', icon: '💁', cost: 320, salary: 45, max: 1,
    desc: 'Recebe os clientes e aumenta a paciência da fila em até 25%, conforme o salário.', speed: 2.55,
    expansion: 1, bonus: 'patience'
  },
  barista: {
    id: 'barista', name: 'Barista', icon: '🧑‍🍳', cost: 380, salary: 55, max: 1,
    desc: 'Cuida do bar e aumenta as gorjetas em até 15%, conforme o salário.', speed: 2.5,
    expansion: 2, bonus: 'tips'
  },
  manager: {
    id: 'manager', name: 'Gerente', icon: '📋', cost: 520, salary: 70, max: 1,
    desc: 'Organiza a equipe e reduz a folha de salários em até 10%, conforme o salário.', speed: 2.6,
    expansion: 3, bonus: 'salary'
  }
};

const STAFF_NAMES = ['Ana', 'Bia', 'Caio', 'Duda', 'Enzo', 'Flora', 'Gabi', 'Hugo', 'Iara', 'João',
  'Kika', 'Léo', 'Malu', 'Nina', 'Otto', 'Pipa', 'Rui', 'Sol', 'Téo', 'Vivi'];

/* Three gradual expansions. The first one only opens after the base team is
   maxed, every upgrade is complete and all uniforms are owned. Each new level
   adds physical space, build slots, a specialist role and exclusive items. */
const EXPANSIONS = [
  {
    id: 1, name: 'Varanda Gourmet', icon: '🌿', cost: 6500,
    desc: 'Uma varanda de madeira com pergolado, luzes e mesas ao ar livre.',
    unlocks: ['4 espaços de mesa', 'Recepcionista', 'Banco de espera', 'Fonte de jardim'],
    staffRole: 'host', tables: 4, decor: 4
  },
  {
    id: 2, name: 'Salão Jardim', icon: '🪴', cost: 10000,
    desc: 'Uma estufa envidraçada ao lado da cozinha, com bar de drinks.',
    unlocks: ['3 espaços de mesa', 'Barista', 'Bar de drinks', 'Piano', 'Aquário'],
    staffRole: 'barista', tables: 3, decor: 3
  },
  {
    id: 3, name: 'Terraço Panorâmico', icon: '🌇', cost: 15000,
    desc: 'Um jardim alto com lareira e vista para a praça fecha a expansão.',
    unlocks: ['3 espaços de mesa', 'Gerente', 'Ilha de sobremesas', 'Lareira', 'Adega'],
    staffRole: 'manager', tables: 3, decor: 3
  },
  {
    id: 4, name: 'Salão Nobre', icon: '🏛️', cost: 22000,
    desc: 'Uma ala interna de pé-direito alto, com lustres e mesas de gala do outro lado do salão.',
    unlocks: ['6 espaços de mesa', 'Lustre de cristal', 'Piso de madeira nobre', 'Paredes de gala'],
    tables: 6, decor: 5
  },
  {
    id: 5, name: 'Praça Externa', icon: '⛲', cost: 30000,
    desc: 'Um pátio ao ar livre em frente à casa, com coreto, luzes e mesas sob o céu.',
    unlocks: ['6 espaços de mesa', 'Coreto do jardim', 'Iluminação de praça', 'Piso de pedra'],
    tables: 6, decor: 6
  }
];
const EXPANSION_BY_ID = Object.fromEntries(EXPANSIONS.map((e) => [e.id, e]));

/* Franchise (prestige) layer. Once every upgrade is maxed and the restaurant
   reaches 5 stars, the player can open a brand-new unit from zero. The old
   money can be changed into the franchise currency ("Francos") at a rate that
   improves with each new unit and with the exchange perk. Francos and perks
   survive every reset. */
const FRANCHISE = {
  currency: { id: 'franco', name: 'Francos', symbol: '₣' },
  minStars: 3,            // reputation needed to unlock the franchise network
  exchangeBase: 400,      // dollars needed for 1 franco at the first unit
  exchangeStep: 0.08,     // each opened franchise improves the rate by 8%
  bonusBase: 12,
  bonusPerStar: 4,
  bonusPerExpansion: 6,
  bonusPerDay: 0.35,
  perks: [
    {
      id: 'capital', name: 'Capital de giro', icon: '💼', max: 5, base: 12, growth: 1.55,
      desc: 'Cada nova unidade abre com mais dinheiro no caixa.',
      effectText: (l) => l ? `+${fmtMoney(250 * l)} iniciais` : 'Caixa inicial padrão'
    },
    {
      id: 'charm', name: 'Charme da marca', icon: '✨', max: 5, base: 14, growth: 1.55,
      desc: 'A fama da rede faz os clientes deixarem gorjetas melhores.',
      effectText: (l) => `+${l * 4}% de gorjetas`
    },
    {
      id: 'training', name: 'Treinamento da rede', icon: '🎓', max: 4, base: 18, growth: 1.6,
      desc: 'Funcionários andam e trabalham mais rápido em todas as unidades.',
      effectText: (l) => `+${l * 6}% velocidade da equipe`
    },
    {
      id: 'marketing', name: 'Marketing de rede', icon: '📣', max: 4, base: 16, growth: 1.6,
      desc: 'A marca atrai mais clientes para cada unidade.',
      effectText: (l) => `+${l * 5}% fluxo de clientes`
    },
    {
      id: 'exchange', name: 'Câmbio preferencial', icon: '💱', max: 3, base: 20, growth: 1.7,
      desc: 'Reduz quantos dólares são necessários para comprar 1 franco.',
      effectText: (l) => `-${l * 8}% no custo do câmbio`
    }
  ]
};

const TABLE_SEATS = [
  { side: 'n', x: 0, z: -1.55, rot: 0, plate: [0, -0.5] },
  { side: 's', x: 0, z: 1.55, rot: Math.PI, plate: [0, 0.5] },
  { side: 'e', x: 1.55, z: 0, rot: -Math.PI / 2, plate: [0.5, 0] },
  { side: 'w', x: -1.55, z: 0, rot: Math.PI / 2, plate: [-0.5, 0] }
];
const TABLE_SEATS_2 = [
  { side: 'e', x: 1.15, z: 0, rot: -Math.PI / 2, plate: [0.38, 0] },
  { side: 'w', x: -1.15, z: 0, rot: Math.PI / 2, plate: [-0.38, 0] }
];
const TABLE_SEATS_6 = [
  { side: 'n', x: -0.62, z: -1.5, rot: 0, plate: [-0.3, -0.45] },
  { side: 'n', x: 0.62, z: -1.5, rot: 0, plate: [0.3, -0.45] },
  { side: 's', x: -0.62, z: 1.5, rot: Math.PI, plate: [-0.3, 0.45] },
  { side: 's', x: 0.62, z: 1.5, rot: Math.PI, plate: [0.3, 0.45] },
  { side: 'e', x: 1.55, z: 0, rot: -Math.PI / 2, plate: [0.5, 0] },
  { side: 'w', x: -1.55, z: 0, rot: Math.PI / 2, plate: [-0.5, 0] }
];
const TABLE_SEATS_BY_TYPE = {
  table: TABLE_SEATS,
  table2: TABLE_SEATS_2,
  table6: TABLE_SEATS_6
};
const TABLE_TYPES = Object.keys(TABLE_SEATS_BY_TYPE);
const isTableType = (type) => TABLE_TYPES.includes(type);
const tableSeatsFor = (type) => TABLE_SEATS_BY_TYPE[type] || TABLE_SEATS;

// Five purchasable uniforms. Colours are applied to the chef and every staff
// member, so the whole restaurant changes its look at once.
const SHIRT_COLORS = ['#4f7d86', '#a9553f', '#6d8f5d', '#c58b3f', '#6e6a9e', '#a34d68', '#4d6b9c', '#b76d3e', '#7b8f8a', '#c4a44a'];
const PANTS_COLORS = ['#3f4854', '#5b4636', '#2f3d4a', '#594b58', '#3d4f42', '#4a3e33'];
const SKIN_COLORS = ['#e8b48d', '#d69a6c', '#b9794f', '#8f5d3c', '#f0c5a1'];
const HAIR_COLORS = ['#3a2417', '#171310', '#a56a32', '#d6b070', '#6d4a2f', '#8c8c8c'];

const UNIFORMS = [
  {
    id: 'bistro', name: 'Bistrô Francês', icon: '🇫🇷', cost: 240,
    shirt: '#f4efe2', pants: '#2b3242', apron: '#334b6b',
    desc: 'Camisa creme e avental azul-marinho com acabamento de bistrô.'
  },
  {
    id: 'trattoria', name: 'Trattoria', icon: '🇮🇹', cost: 320,
    shirt: '#f6ead2', pants: '#3a2e28', apron: '#7d2f2a',
    desc: 'Tons de vinho e creme inspirados nas cozinhas italianas.'
  },
  {
    id: 'sushi', name: 'Sushi Bar', icon: '🍣', cost: 420,
    shirt: '#e9eef0', pants: '#1f2a30', apron: '#233b43',
    desc: 'Visual minimalista em azul-petróleo para uma casa japonesa.'
  },
  {
    id: 'diner', name: 'Diner Retrô', icon: '🍔', cost: 520,
    shirt: '#f7e3b8', pants: '#2e3a4a', apron: '#b23a3a',
    desc: 'Cores vintage de lanchonete americana dos anos 50.'
  },
  {
    id: 'premium', name: 'Chef Premium', icon: '⭐', cost: 680,
    shirt: '#202624', pants: '#141918', apron: '#c9a24a',
    desc: 'Preto e dourado para um chef de alta gastronomia.'
  }
];
const UNIFORM_BY_ID = Object.fromEntries(UNIFORMS.map((u) => [u.id, u]));

export {
  $, $$, clamp, lerp, damp, rand, randInt, pick, dist2, fmtMoney, fmtClock, uid,
  SAVE_KEY, SETTINGS_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, GAME_NAME, DEFAULT_RESTAURANT_NAME, MAX_RESTAURANT_NAME, sanitizeRestaurantName,
  RESTAURANT_STYLES, RESTAURANT_STYLE_BY_ID, DEFAULT_RESTAURANT_STYLE, restaurantStyle, dishCuisine,
  ROOM, DOOR, PAY, COUNTER_STOOLS, KITCHEN, KITCHEN_DEPTH, KITCHEN_ROWS, KITCHEN_EXPANSIONS, KITCHEN_EXPANSION_BY_LEVEL,
  DISHES, DISH_BY_ID, dishesForStyle, PRICE_LEVELS, MACHINES, STATION_TYPES, isStationType, stationName,
  BUILD_ITEMS, DEFAULT_MENU, DEFAULT_MENU_BY_STYLE, defaultMenuForStyle, UPGRADES, STAFF_DEFS, STAFF_NAMES, EXPANSIONS, EXPANSION_BY_ID, FRANCHISE,
  UNIFORMS, UNIFORM_BY_ID, SHIRT_COLORS, PANTS_COLORS, SKIN_COLORS, HAIR_COLORS,
  TABLE_SEATS, TABLE_SEATS_2, TABLE_SEATS_6, TABLE_SEATS_BY_TYPE, TABLE_TYPES, isTableType, tableSeatsFor
};
