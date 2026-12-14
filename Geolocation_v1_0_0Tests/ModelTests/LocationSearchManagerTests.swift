//
//  LocationSearchManagerTests.swift
//  Geolocation_v1_0_0Tests
//

import XCTest
import MapKit
@testable import Allim

/// Covers the Add Store search: which answers reach the results, and how
/// places are grouped into stores.
final class LocationSearchManagerTests: XCTestCase {

    private let here = CLLocationCoordinate2D(latitude: 47.6101, longitude: -122.2015)

    /// Records each search instead of running it, so a test decides when, and
    /// in what order, the answers come back.
    private final class FakePlaceSearch {
        struct Pending {
            let query: String
            let complete: ([MKMapItem], Error?) -> Void
        }
        private(set) var pending: [Pending] = []
        private(set) var cancelled: [String] = []

        var search: LocationSearchManager.PlaceSearch {
            return { [unowned self] request, completion in
                let query = request.naturalLanguageQuery ?? ""
                self.pending.append(Pending(query: query, complete: completion))
                return { self.cancelled.append(query) }
            }
        }

        func answer(_ query: String, with items: [MKMapItem]) {
            pending.first(where: { $0.query == query })!.complete(items, nil)
        }

        func fail(_ query: String) {
            pending.first(where: { $0.query == query })!.complete([], MKError(.loadingThrottled))
        }
    }

    private func place(_ name: String, latitude: Double, longitude: Double) -> MKMapItem {
        let item = MKMapItem(placemark: MKPlacemark(
            coordinate: CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
        ))
        item.name = name
        return item
    }

    /// Lets the main-queue hop in the search completion run.
    private func drainMainQueue() {
        let done = expectation(description: "main queue drained")
        DispatchQueue.main.async { done.fulfill() }
        wait(for: [done], timeout: 1)
    }

    private func makeManager(_ fake: FakePlaceSearch) -> LocationSearchManager {
        let manager = LocationSearchManager(placeSearch: fake.search)
        manager.userLocation = here
        return manager
    }

    // MARK: - Stale answers

    func testAnswerToEarlierKeystrokeArrivingLastIsIgnored() {
        let fake = FakePlaceSearch()
        let manager = makeManager(fake)

        manager.searchNearbyStores(query: "T")
        manager.searchNearbyStores(query: "T&")
        manager.searchNearbyStores(query: "T&T")

        fake.answer("T&T", with: [place("T&T Supermarket", latitude: 47.611, longitude: -122.2)])
        fake.answer("T&", with: [place("Target", latitude: 47.62, longitude: -122.2)])
        fake.answer("T", with: [place("Tully's Coffee", latitude: 47.6, longitude: -122.2)])
        drainMainQueue()

        XCTAssertEqual(manager.searchResults.map(\.name), ["T&T Supermarket"])
        XCTAssertFalse(manager.isSearching)
    }

    func testNewQueryCancelsTheSearchInFlight() {
        let fake = FakePlaceSearch()
        let manager = makeManager(fake)

        manager.searchNearbyStores(query: "T")
        manager.searchNearbyStores(query: "T&")

        XCTAssertEqual(fake.cancelled, ["T"])
    }

    /// A cancelled or throttled earlier search must not show an error over the
    /// current results.
    func testErrorFromStaleSearchIsIgnored() {
        let fake = FakePlaceSearch()
        let manager = makeManager(fake)

        manager.searchNearbyStores(query: "T&")
        manager.searchNearbyStores(query: "T&T")
        fake.answer("T&T", with: [place("T&T Supermarket", latitude: 47.611, longitude: -122.2)])
        fake.fail("T&")
        drainMainQueue()

        XCTAssertEqual(manager.locationError, "")
        XCTAssertEqual(manager.searchResults.count, 1)
    }

    func testClearingTheQueryDropsAnAnswerStillInFlight() {
        let fake = FakePlaceSearch()
        let manager = makeManager(fake)

        manager.searchNearbyStores(query: "T&T")
        manager.searchNearbyStores(query: "")
        fake.answer("T&T", with: [place("T&T Supermarket", latitude: 47.611, longitude: -122.2)])
        drainMainQueue()

        XCTAssertTrue(manager.searchResults.isEmpty)
        XCTAssertFalse(manager.isSearching)
    }

    func testErrorFromCurrentSearchIsShown() {
        let fake = FakePlaceSearch()
        let manager = makeManager(fake)

        manager.searchNearbyStores(query: "T&T")
        fake.fail("T&T")
        drainMainQueue()

        XCTAssertTrue(manager.locationError.hasPrefix("Search failed"))
        XCTAssertFalse(manager.isSearching)
    }

    // MARK: - Grouping

    /// Branches spelled "T&T" and "T & T" are one store, and the new nearby
    /// branch decides "Nearest" whichever spelling it has.
    func testBranchesSpelledDifferentlyGroupIntoOneStore() {
        let results = LocationSearchManager.groupedStores(
            from: [
                place("T&T Supermarket", latitude: 47.70, longitude: -122.20),
                place("T & T Supermarket", latitude: 47.612, longitude: -122.2015),
                place("Target", latitude: 47.65, longitude: -122.20),
            ],
            near: here
        )

        XCTAssertEqual(results.map(\.name), ["T&T Supermarket", "Target"])
        let tAndT = results[0]
        XCTAssertEqual(tAndT.locationCount, 2)
        XCTAssertEqual(tAndT.id, "tandt-supermarket")
        XCTAssertLessThan(tAndT.nearestDistance, 500)
    }

    func testDifferentStoresStaySeparate() {
        let results = LocationSearchManager.groupedStores(
            from: [
                place("Target", latitude: 47.62, longitude: -122.20),
                place("Target Optical", latitude: 47.63, longitude: -122.20),
            ],
            near: here
        )

        XCTAssertEqual(results.map(\.name), ["Target", "Target Optical"])
    }
}
