//
//  Store.swift
//  Geolocation_v1.0.0
//
//  Created by James Jeon on 10/14/24.
//

import Foundation

struct Store: Codable, Identifiable, Hashable {
    var id: String // Firestore document ID - now based on normalized store name
    let name: String
    var reminderCount: Int = 0
    var sortOrder: Int? = nil
    var imageURL: String? = nil

    enum CodingKeys: String, CodingKey {
        case id
        case name
        case reminderCount
        case sortOrder
        case imageURL
    }

    /// Generate a normalized store ID from a store name
    /// This ensures all locations of the same store chain share the same ID
    static func normalizedId(from name: String) -> String {
        return name
            .lowercased()
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: " ", with: "-")
            .replacingOccurrences(of: "'", with: "")
            .replacingOccurrences(of: ".", with: "")
            .replacingOccurrences(of: ",", with: "")
            .replacingOccurrences(of: "&", with: "and")
    }

    /// The key that decides whether two names are the same store.
    ///
    /// `normalizedId` is saved as the store's ID, so it can't change, and it
    /// keeps spacing: "T&T Supermarket" gives `tandt-supermarket` but
    /// "T & T Supermarket" gives `t-and-t-supermarket`. It also keeps the curly
    /// apostrophe Apple Maps writes ("Trader Joe’s"). This key drops spacing,
    /// punctuation and accents, so those spellings agree. Use it to compare
    /// names, never as an ID.
    ///
    /// Passing a `normalizedId` gives the same key as passing the name it came from.
    static func matchKey(from name: String) -> String {
        let folded = name
            .folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil)
            .lowercased()
            .replacingOccurrences(of: "&", with: "and")
        return String(folded.filter { $0.isLetter || $0.isNumber })
    }

    /// Create a Store from just a name (for name-based store tracking)
    init(name: String, reminderCount: Int = 0, sortOrder: Int? = nil, imageURL: String? = nil) {
        self.id = Store.normalizedId(from: name)
        self.name = name
        self.reminderCount = reminderCount
        self.sortOrder = sortOrder
        self.imageURL = imageURL
    }

    /// Full initializer for backward compatibility and explicit ID setting
    init(id: String, name: String, reminderCount: Int = 0, sortOrder: Int? = nil, imageURL: String? = nil) {
        self.id = id
        self.name = name
        self.reminderCount = reminderCount
        self.sortOrder = sortOrder
        self.imageURL = imageURL
    }
}
