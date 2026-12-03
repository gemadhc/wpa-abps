import { requestRoute } from "../actions/googlemap.js";

function getCurrentLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation not supported"));
      return;
    }
    const options = {
      enableHighAccuracy: false, // turn off for faster response            // wait up to 5 seconds
      maximumAge: 0              // don't use cached position
    };
	resolve({
      latitude: 45.4943675930669, longitude: -122.60481262320748
    })

    /*navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: 45.4943675930669, longitude: -122.60481262320748
        });
      },
      (error) => {
        console.error("Geolocation error:", error);
        reject(error);
      },
      options
    );*/
  });
}

//Helper to convert stop address into Google Maps waypoint
function convertToWayPoint(address) {
  return {
    address: `${address.street} ${address.city} ${address.state} ${address.zipcode}`,
  };
}

// Create and request a route
const createRoute = async (waypoints, currentLocation, destination) => {
	return new Promise(async(resolve, reject) =>{
	    const body = {
	    origin: {
	    	location: {
	    		latLng: currentLocation
	    	}
	    },
	    destination: {
	    	location: {
	    		latLng: currentLocation
	    	}
	    },
	    intermediates: waypoints,
	    travelMode: "DRIVE",
	    optimizeWaypointOrder: "true"
	  };
	  // Assuming requestRoute sends the API request:
	  const order = await requestRoute(body);
	  resolve(order)
	})
  
};

// Same set of stops -> same order: don't ask Google again on every refresh.
const routeCache = new Map();
const cacheKey = (stops) => stops.map((s) => s.stopID).sort().join(',');

// Main function to route stops. Always returns every stop: the routed ones in
// driving order, then any beyond the waypoint limit in their original order.
export const routeStops = async (stoplist) => {
  if (!stoplist?.length) return [];
  const key = cacheKey(stoplist);
  const cached = routeCache.get(key);
  if (cached) {
    const byID = new Map(stoplist.map((s) => [s.stopID, s]));
    return cached.map((id) => byID.get(id)).filter(Boolean);
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return stoplist;
  try {
    const currentLocation = await getCurrentLocation();
    const limit = Number(process.env.MAX_WAYPOINTS) || 10;
    const stopsToRoute = stoplist.slice(0, limit);
    const waypoints = stopsToRoute.map((stop) => convertToWayPoint(stop));
    const order = await createRoute(waypoints, currentLocation);

    if (Array.isArray(order) && order.length && order[0] != -1) {
      const routed = order.map((i) => stopsToRoute[i]).filter(Boolean);
      const ordered = [...routed, ...stoplist.filter((s) => !routed.includes(s))];
      routeCache.set(key, ordered.map((s) => s.stopID));
      return ordered;
    }
    return stoplist;
  } catch (err) {
    return stoplist; // fallback
  }
};
