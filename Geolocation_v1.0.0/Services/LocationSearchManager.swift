//
//  LocationSearchManager.swift
//  Geolocation_v1.0.0
//
//  Created by Claude on 11/14/25.
//

import Foundation
import CoreLocation
import MapKit

class LocationSearchManager: NSObject, ObservableObject {
    @Published var userLocation: CLLocationCoordinate2D?
    @Published var isLocationAuthorized: Bool = false
    @Published var locationError: String = ""
    @Published var searchResults: [SearchResultStore] = []
    @Published var isSearching: Bool = false

    private let locationManager = CLLocationManager()
    private let searchRadius: CLLocationDistance = 10000 // 10km radius

    /// Starts a place search and returns a way to cancel it. The completion
    /// gets the found places, or an error.
    typealias PlaceSearch = (
        MKLocalSearch.Request,
        @escaping ([MKMapItem], Error?) -> Void
    ) -> () -> Void

    /// Apple Maps. Tests swap in their own to control when answers arrive.
    static let mapKitSearch: PlaceSearch = { request, completion in
        let search = MKLocalSearch(request: request)
        search.start { response, error in
            completion(response?.mapItems ?? [], error)
        }
        return { search.cancel() }
    }

    private let placeSearch: PlaceSearch
    /// Cancels the search in flight; called when a newer query starts.
    private var cancelActiveSearch: (() -> Void)?
    /// Bumped by every query; a search's answer is used only if it still matches.
    private var searchGeneration = 0

    init(placeSearch: @escaping PlaceSearch = LocationSearchManager.mapKitSearch) {
        self.placeSearch = placeSearch
        super.init()
        locationManager.delegate = self
        locationManager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    func requestLocationPermission() {
        locationManager.requestWhenInUseAuthorization()
    }

    func requestLocation() {
        locationManager.requestLocation()
    }

    /// Search for places near user's location based on query
    /// Results are grouped by store name - each unique store name appears once
    ///
    /// Called on every keystroke. Only the newest call's answer may update the
    /// results: MapKit can answer an earlier, shorter query ("T&") after the
    /// full one ("T&T"), and that answer would otherwise replace the right
    /// results. Call on the main thread, as SwiftUI does.
    func searchNearbyStores(query: String) {
        // A new query makes every search still in flight stale.
        cancelActiveSearch?()
        cancelActiveSearch = nil
        searchGeneration += 1
        let generation = searchGeneration

        guard !query.isEmpty else {
            isSearching = false
            searchResults = []
            return
        }

        guard let userLocation = userLocation else {
            isSearching = false
            locationError = "Location not available. Please enable location services."
            return
        }

        isSearching = true
        locationError = ""

        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = query
        request.region = MKCoordinateRegion(
            center: userLocation,
            latitudinalMeters: searchRadius * 2,
            longitudinalMeters: searchRadius * 2
        )

        cancelActiveSearch = placeSearch(request) { [weak self] mapItems, error in
            // MapKit calls back on the main thread; hop anyway so the
            // generation check and the published state are only touched there.
            DispatchQueue.main.async {
                guard let self = self, generation == self.searchGeneration else { return }
                self.cancelActiveSearch = nil
                self.isSearching = false

                if let error = error {
                    #if DEBUG
                    print("LocationSearchManager: Search error: \(error.localizedDescription)")
                    #endif
                    self.locationError = "Search failed: \(error.localizedDescription)"
                    self.searchResults = []
                    return
                }

                self.searchResults = Self.groupedStores(
                    from: mapItems,
                    near: userLocation
                )
                #if DEBUG
                print("LocationSearchManager: Found \(self.searchResults.count) unique store names")
                #endif
            }
        }
    }

    /// Groups map items into one entry per store, nearest first.
    ///
    /// Items group by `Store.matchKey`, so "T&T Supermarket" and
    /// "T & T Supermarket" are one store rather than two rows. The entry takes
    /// the name and ID of the first item MapKit returned for it.
    static func groupedStores(
        from mapItems: [MKMapItem],
        near userLocation: CLLocationCoordinate2D
    ) -> [SearchResultStore] {
        let origin = CLLocation(latitude: userLocation.latitude, longitude: userLocation.longitude)
        var storeGroups: [String: (displayName: String, distances: [CLLocationDistance])] = [:]

        for mapItem in mapItems {
            guard let name = mapItem.name,
                  let location = mapItem.placemark.location else {
                continue
            }

            // Remember the store's real homepage from the place record. Without it the
            // logo lookup has nothing but the name to go on and has to guess a domain,
            // which is how a store like "Claro's Italian Markets" (claros.com) ends up
            // showing another brand's logo.
            StoreLogoProvider.shared.recordPlaceWebsite(storeName: name, url: mapItem.url)

            let key = Store.matchKey(from: name)
            guard !key.isEmpty else { continue }
            let distance = location.distance(from: origin)

            if var existing = storeGroups[key] {
                existing.distances.append(distance)
                storeGroups[key] = existing
            } else {
                storeGroups[key] = (displayName: name, distances: [distance])
            }
        }

        return storeGroups.values
            .map { group in
                SearchResultStore(
                    id: Store.normalizedId(from: group.displayName),
                    name: group.displayName,
                    nearestDistance: group.distances.min() ?? 0,
                    locationCount: group.distances.count
                )
            }
            .sorted { $0.nearestDistance < $1.nearestDistance }
    }
}

// MARK: - CLLocationManagerDelegate
extension LocationSearchManager: CLLocationManagerDelegate {
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        checkLocationAuthorization()
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }

        DispatchQueue.main.async {
            self.userLocation = location.coordinate
            self.isLocationAuthorized = true
            #if DEBUG
            print("LocationSearchManager: Location updated: \(location.coordinate.latitude), \(location.coordinate.longitude)")
            #endif
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        #if DEBUG
        print("LocationSearchManager: Location error: \(error.localizedDescription)")
        #endif
        DispatchQueue.main.async {
            self.locationError = "Failed to get location: \(error.localizedDescription)"
        }
    }

    private func checkLocationAuthorization() {
        switch locationManager.authorizationStatus {
        case .notDetermined:
            locationManager.requestWhenInUseAuthorization()
        case .restricted:
            DispatchQueue.main.async {
                self.locationError = "Location access is restricted."
                self.isLocationAuthorized = false
            }
        case .denied:
            DispatchQueue.main.async {
                self.locationError = "Location permission denied. Please enable in Settings."
                self.isLocationAuthorized = false
            }
        case .authorizedAlways, .authorizedWhenInUse:
            DispatchQueue.main.async {
                self.isLocationAuthorized = true
                self.locationError = ""
            }
            locationManager.requestLocation()
        @unknown default:
            break
        }
    }
}

// MARK: - SearchResultStore Model
/// Represents a unique store name from search results
/// Groups all locations of the same store chain together
struct SearchResultStore: Identifiable {
    let id: String // Normalized store name as ID
    let name: String
    let nearestDistance: CLLocationDistance // Distance to nearest location in meters
    let locationCount: Int // Number of locations found nearby

    var distanceFormatted: String {
        let miles = nearestDistance * 0.000621371 // Convert meters to miles
        return String(format: "%.1f mi", miles)
    }

    var locationCountFormatted: String {
        if locationCount == 1 {
            return "1 location nearby"
        } else {
            return "\(locationCount) locations nearby"
        }
    }

    /// Convert to Store model for saving to database
    func toStore() -> Store {
        // Use normalized name-based ID so all locations share the same store
        return Store(name: name)
    }
}
