// ============================================================
// NUISAP MAP – CENTRAL STATE STORE & WINDOW BRIDGE (js/app/state.js)
// Bảo toàn 100% hợp đồng biến toàn cục window.* cho các module
// vệ tinh: js/itinerary.js, js/specialties.js, chatbot/chatbot.js
// ============================================================

export const DEFAULT_CENTER = [105.267768, 10.262644];

export const regionCoords = [
  [105.28841819246551, 10.25976845936709],
  [105.26661719912855, 10.240004604385135],
  [105.26095237408822, 10.24591699791054],
  [105.25022353798025, 10.260528583148007],
  [105.27065124039835, 10.285358284218805],
  [105.2706652462982, 10.285600583246355],
  [105.27088074825171, 10.286734138446143],
  [105.28690947035375, 10.261796986815968],
  [105.28841819246551, 10.25976845936709],
];

export const lngs = regionCoords.map((c) => c[0]);
export const lats = regionCoords.map((c) => c[1]);

export const TOURISM_ZONES = {
  all: {
    id: "all",
    bounds: [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
  },
  ho_ong_thoai: {
    id: "ho_ong_thoai",
    center: [105.267768, 10.262644],
    zoom: 15.0,
  },
  truc_lam: {
    id: "truc_lam",
    center: [105.2615, 10.252],
    zoom: 15.4,
  },
  trung_tam: {
    id: "trung_tam",
    center: [105.2735, 10.2665],
    zoom: 14.9,
  },
};

export const synth = window.speechSynthesis;

export const AppState = {
  map: null,
  currentMapStyle: "streets",
  currentUtterance: null,

  activeZone: "all",
  activeCategoryFilter: "all",
  activeLocationFeature: null,
  activeLocationId: null,
  activeLocationName: "",
  activeLocationPriceItems: [],

  allLocations: [],
  allPriceItemsCache: [],
  currentFilteredLocations: [],

  userLocation: null,
  userMarker: null,
  currentAuthUser: null,
  userBookmarkedIds: [],
  itineraryMarkers: [],
  selectedReviewFiles: [],

  get supabase() {
    return window.supabaseClient;
  },

  setMap(mapInstance) {
    this.map = mapInstance;
    window.map = mapInstance;
  },

  setAllLocations(list) {
    this.allLocations = Array.isArray(list) ? list : [];
    window.allLocations = this.allLocations;
  },

  setAllPriceItemsCache(list) {
    this.allPriceItemsCache = Array.isArray(list) ? list : [];
    window.allPriceItemsCache = this.allPriceItemsCache;
  },
};

// Khởi tạo sẵn các biến cầu nối trên window
window.allLocations = AppState.allLocations;
window.allPriceItemsCache = AppState.allPriceItemsCache;
window._itineraryMarkersRef = AppState.itineraryMarkers;
window.getUserLocation = () => AppState.userLocation;

window.getItineraryMarkers = () => AppState.itineraryMarkers;
window.setItineraryMarkers = (arr) => {
  AppState.itineraryMarkers = Array.isArray(arr) ? arr : [];
  window._itineraryMarkersRef = AppState.itineraryMarkers;
};
window.addItineraryMarker = (marker) => {
  AppState.itineraryMarkers.push(marker);
};
window.clearItineraryMarkers = () => {
  AppState.itineraryMarkers.forEach((m) => m.remove());
  AppState.itineraryMarkers = [];
  window._itineraryMarkersRef = AppState.itineraryMarkers;
};
