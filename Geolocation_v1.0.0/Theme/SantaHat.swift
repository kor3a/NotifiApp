//
//  SantaHat.swift
//  Geolocation_v1.0.0
//
//  A tiny Santa hat perched on the first letter of a line of text — the
//  user's name in the Stores greeting, over the holidays.
//

import SwiftUI
import UIKit

extension View {
    /// Sets a Santa hat on the first letter of `text`, which this view must
    /// be drawing as a single line in the font `fontName` at `size`.
    ///
    /// The hat is placed from the font's own metrics rather than guessed, so
    /// it lands on the letter's cap height (or x-height for a short lowercase
    /// letter), and it follows the text down if `minimumScaleFactor` shrinks it.
    /// Does nothing outside the holiday season.
    func santaHatOnFirstLetter(of text: String, fontName: String, size: CGFloat) -> some View {
        modifier(SantaHatOnFirstLetter(text: text, fontName: fontName, size: size))
    }
}

private struct SantaHatOnFirstLetter: ViewModifier {
    let text: String
    let fontName: String
    let size: CGFloat

    @State private var renderedSize: CGSize = .zero

    func body(content: Content) -> some View {
        if HolidaySeason.isActive, let first = text.first, first.isLetter || first.isNumber {
            content
                .onGeometryChange(for: CGSize.self) { $0.size } action: { renderedSize = $0 }
                .overlay(alignment: .topLeading) {
                    if renderedSize.width > 0 {
                        hat(on: first)
                    }
                }
        } else {
            content
        }
    }

    private func hat(on first: Character) -> some View {
        let font = UIFont(name: fontName, size: size) ?? .systemFont(ofSize: size, weight: .heavy)
        let attributes: [NSAttributedString.Key: Any] = [.font: font]
        let letterWidth = (String(first) as NSString).size(withAttributes: attributes).width
        let naturalWidth = (text as NSString).size(withAttributes: attributes).width

        // `minimumScaleFactor` draws a long name smaller inside the same frame.
        let scale = naturalWidth > 0 ? min(1, renderedSize.width / naturalWidth) : 1

        // How tall the letter stands: cap height, unless it's a lowercase
        // letter without an ascender, which only reaches the x-height.
        let ascenders: Set<Character> = ["b", "d", "f", "h", "k", "l", "t"]
        let isShort = first.isLowercase && !ascenders.contains(first)
        let letterHeight = isShort ? font.xHeight : font.capHeight

        // The line is centered in the frame; the letter's top sits that far
        // below the line's top.
        let lineTop = renderedSize.height / 2 - font.lineHeight * scale / 2
        let letterTop = lineTop + (font.ascender - letterHeight) * scale

        let hatWidth = max(letterWidth * scale * 1.1, 16)
        let hatHeight = hatWidth * 1.05

        return SantaHatView()
            .frame(width: hatWidth, height: hatHeight)
            // Jaunty: tipped toward the rest of the name.
            .rotationEffect(.degrees(14), anchor: .bottom)
            .offset(
                x: letterWidth * scale * 0.5 - hatWidth / 2,
                // The brim sits a touch down over the letter's top.
                y: letterTop - hatHeight * 0.84
            )
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// The hat itself: a red cone flopping over to one side, a white pom-pom on
/// the tip and a white fur brim. Drawn to fill whatever frame it's given.
struct SantaHatView: View {
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        GeometryReader { proxy in
            let w = proxy.size.width
            let h = proxy.size.height
            ZStack(alignment: .topLeading) {
                SantaHatCone()
                    .fill(
                        LinearGradient(
                            colors: [red, redShade],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )

                // Fur brim.
                Capsule()
                    .fill(fur)
                    .overlay(Capsule().strokeBorder(furEdge, lineWidth: 0.6))
                    .frame(width: w, height: h * 0.26)
                    .offset(y: h * 0.74)

                // Pom-pom hanging off the end of the flopped-over tip.
                Circle()
                    .fill(fur)
                    .overlay(Circle().strokeBorder(furEdge, lineWidth: 0.6))
                    .frame(width: w * 0.3, height: w * 0.3)
                    .offset(x: w * 1.12 - w * 0.15, y: h * 0.46 - w * 0.15)
            }
        }
    }

    // Colors hold up on both canvases: a deeper red against the light blue-grey,
    // a brighter one so it doesn't sink into dark mode. The fur gets a faint
    // edge so it separates from the canvas in light mode.
    private var isDark: Bool { colorScheme == .dark }
    private var red: Color { isDark ? Color(red: 0.96, green: 0.33, blue: 0.33) : Color(red: 0.84, green: 0.16, blue: 0.18) }
    private var redShade: Color { isDark ? Color(red: 0.80, green: 0.20, blue: 0.24) : Color(red: 0.64, green: 0.08, blue: 0.12) }
    private var fur: Color { isDark ? Color(white: 0.95) : .white }
    private var furEdge: Color { isDark ? .white.opacity(0.3) : Color(red: 0.50, green: 0.60, blue: 0.72).opacity(0.7) }
}

/// The red part of the hat: wide at the brim, rising to a peak and then
/// flopping over to the right so the tip hangs out past the brim.
private struct SantaHatCone: Shape {
    func path(in rect: CGRect) -> Path {
        let w = rect.width
        let h = rect.height
        var path = Path()
        path.move(to: CGPoint(x: w * 0.08, y: h * 0.86))
        // Left side up to the peak.
        path.addCurve(
            to: CGPoint(x: w * 0.46, y: h * 0.03),
            control1: CGPoint(x: w * 0.12, y: h * 0.45),
            control2: CGPoint(x: w * 0.24, y: h * 0.03)
        )
        // Over the peak and down to the drooping tip.
        path.addCurve(
            to: CGPoint(x: w * 1.12, y: h * 0.46),
            control1: CGPoint(x: w * 0.76, y: h * 0.03),
            control2: CGPoint(x: w * 1.02, y: h * 0.16)
        )
        // Back along the underside of the flop to the brim.
        path.addCurve(
            to: CGPoint(x: w * 0.92, y: h * 0.86),
            control1: CGPoint(x: w * 0.94, y: h * 0.4),
            control2: CGPoint(x: w * 0.86, y: h * 0.58)
        )
        path.closeSubpath()
        return path
    }
}

#Preview {
    VStack(alignment: .leading, spacing: 30) {
        Text("James")
            .font(OrganicPalette.display(34))
            .santaHatOnFirstLetter(of: "James", fontName: "Commissioner-ExtraBold", size: 34)
        Text("there")
            .font(OrganicPalette.display(34))
            .santaHatOnFirstLetter(of: "there", fontName: "Commissioner-ExtraBold", size: 34)
    }
    .padding(40)
}
