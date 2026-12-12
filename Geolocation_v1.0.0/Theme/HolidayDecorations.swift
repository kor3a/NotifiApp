//
//  HolidayDecorations.swift
//  Geolocation_v1.0.0
//
//  The smaller holiday trimmings hung around the app between December 1 and
//  January 6: a twinkling string of lights, a sprig of holly and the cap and
//  hook that turn a store's logo into a tree ornament. Each one draws nothing
//  outside the season, so callers can place them unconditionally.
//

import SwiftUI

// MARK: - String of lights

/// A string of lights swagged across the full width it's given, the bulbs
/// slowly twinkling. Still under Reduce Motion. Never takes a touch and is
/// hidden from VoiceOver.
struct HolidayLightString: View {
    /// Roughly how far apart the hooks the wire hangs from are.
    var spanWidth: CGFloat = 58
    /// How far each swag dips below the hooks.
    var sag: CGFloat = 8

    /// The height the string needs: the swag plus a hanging bulb.
    static let height: CGFloat = 30

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        if HolidaySeason.isActive {
            TimelineView(.animation(minimumInterval: 1.0 / 20, paused: reduceMotion)) { timeline in
                let time = reduceMotion ? 0 : timeline.date.timeIntervalSinceReferenceDate
                Canvas { context, size in
                    draw(in: &context, size: size, time: time)
                }
            }
            .frame(height: Self.height)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    private var isDark: Bool { colorScheme == .dark }

    private static let bulbColors: [Color] = [
        Color(red: 0.92, green: 0.20, blue: 0.22),   // red
        Color(red: 0.98, green: 0.76, blue: 0.20),   // gold
        Color(red: 0.16, green: 0.66, blue: 0.38),   // green
        Color(red: 0.22, green: 0.56, blue: 0.95),   // blue
    ]

    private func draw(in context: inout GraphicsContext, size: CGSize, time: Double) {
        let left: CGFloat = 2
        let right = size.width - 2
        let spans = max(2, Int(((right - left) / spanWidth).rounded()))
        let span = (right - left) / CGFloat(spans)
        let top: CGFloat = 3

        var wire = Path()
        wire.move(to: CGPoint(x: left, y: top))
        for index in 0..<spans {
            let start = left + CGFloat(index) * span
            wire.addQuadCurve(
                to: CGPoint(x: start + span, y: top),
                control: CGPoint(x: start + span / 2, y: top + sag * 2)
            )
        }
        context.stroke(
            wire,
            with: .color(isDark ? Color(red: 0.42, green: 0.55, blue: 0.45) : Color(red: 0.16, green: 0.32, blue: 0.22)),
            lineWidth: 1.3
        )

        var bulbIndex = 0
        for index in 0..<spans {
            let start = CGPoint(x: left + CGFloat(index) * span, y: top)
            let end = CGPoint(x: start.x + span, y: top)
            let control = CGPoint(x: start.x + span / 2, y: top + sag * 2)
            for t in [0.28, 0.72] as [CGFloat] {
                let point = CGPoint(
                    x: pow(1 - t, 2) * start.x + 2 * (1 - t) * t * control.x + t * t * end.x,
                    y: pow(1 - t, 2) * start.y + 2 * (1 - t) * t * control.y + t * t * end.y
                )
                // Each bulb breathes at its own pace, so the string twinkles
                // rather than pulsing in unison.
                let speed = 1.1 + Double((bulbIndex * 7) % 5) * 0.32
                let phase = Double(bulbIndex) * 1.9
                let glow = time == 0 ? 0.8 : 0.5 + 0.5 * sin(time * speed + phase)
                drawBulb(
                    in: &context,
                    at: point,
                    color: Self.bulbColors[bulbIndex % Self.bulbColors.count],
                    tilt: t < 0.5 ? -0.28 : 0.28,
                    glow: glow
                )
                bulbIndex += 1
            }
        }
    }

    private func drawBulb(in context: inout GraphicsContext, at point: CGPoint, color: Color, tilt: CGFloat, glow: Double) {
        var bulb = context
        bulb.translateBy(x: point.x, y: point.y)
        bulb.rotate(by: .radians(Double(tilt)))

        // Halo, brighter as the bulb comes up.
        bulb.fill(
            Path(ellipseIn: CGRect(x: -8, y: -1, width: 16, height: 18)),
            with: .color(color.opacity((isDark ? 0.45 : 0.28) * glow))
        )
        // Socket.
        bulb.fill(
            Path(roundedRect: CGRect(x: -2, y: -0.5, width: 4, height: 3.4), cornerRadius: 0.8),
            with: .color(Color(white: isDark ? 0.55 : 0.3))
        )
        // Glass.
        bulb.fill(
            Path(ellipseIn: CGRect(x: -3.3, y: 2.4, width: 6.6, height: 9.4)),
            with: .color(color.opacity(0.7 + 0.3 * glow))
        )
        // Shine.
        bulb.fill(
            Path(ellipseIn: CGRect(x: -1.9, y: 3.8, width: 1.7, height: 2.9)),
            with: .color(.white.opacity(0.75))
        )
    }
}

// MARK: - Holly

/// Two holly leaves and a cluster of berries, drawn to fill its frame.
/// Nothing outside the season.
struct HolidayHolly: View {
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        if HolidaySeason.isActive {
            GeometryReader { proxy in
                let w = proxy.size.width
                let h = proxy.size.height
                ZStack {
                    HollyLeafShape()
                        .fill(leaf)
                        .frame(width: w * 0.6, height: h * 0.5)
                        .rotationEffect(.degrees(-28))
                        .offset(x: -w * 0.2, y: h * 0.05)
                    HollyLeafShape()
                        .fill(leaf)
                        .frame(width: w * 0.6, height: h * 0.5)
                        .rotationEffect(.degrees(28))
                        .offset(x: w * 0.2, y: h * 0.05)
                    ForEach(0..<3, id: \.self) { index in
                        let angle = Double(index) * 2 * .pi / 3 - .pi / 2
                        Circle()
                            .fill(berry)
                            .overlay(
                                Circle()
                                    .fill(.white.opacity(0.5))
                                    .frame(width: w * 0.06)
                                    .offset(x: -w * 0.03, y: -w * 0.03)
                            )
                            .frame(width: w * 0.22, height: w * 0.22)
                            .offset(x: cos(angle) * w * 0.1, y: sin(angle) * w * 0.1 - h * 0.05)
                    }
                }
                .frame(width: w, height: h)
                .shadow(color: .black.opacity(colorScheme == .dark ? 0.35 : 0.15), radius: 1.5, y: 1)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    private var leaf: Color {
        colorScheme == .dark ? Color(red: 0.28, green: 0.70, blue: 0.42) : Color(red: 0.10, green: 0.50, blue: 0.28)
    }

    private var berry: Color {
        colorScheme == .dark ? Color(red: 1.0, green: 0.36, blue: 0.36) : Color(red: 0.86, green: 0.12, blue: 0.16)
    }
}

/// A holly leaf: pointed at both ends with scalloped edges.
private struct HollyLeafShape: Shape {
    func path(in rect: CGRect) -> Path {
        let w = rect.width
        let h = rect.height
        var path = Path()
        path.move(to: CGPoint(x: 0, y: h / 2))
        for i in 0..<3 {
            let x0 = w * CGFloat(i) / 3
            let x1 = w * CGFloat(i + 1) / 3
            let rise = i == 1 ? h * 0.05 : h * 0.15
            path.addQuadCurve(
                to: CGPoint(x: x1, y: i == 2 ? h / 2 : rise),
                control: CGPoint(x: (x0 + x1) / 2, y: rise + h * 0.25)
            )
        }
        for i in (0..<3).reversed() {
            let x0 = w * CGFloat(i + 1) / 3
            let x1 = w * CGFloat(i) / 3
            let drop = i == 1 ? h * 0.95 : h * 0.85
            path.addQuadCurve(
                to: CGPoint(x: x1, y: i == 0 ? h / 2 : drop),
                control: CGPoint(x: (x0 + x1) / 2, y: drop - h * 0.25)
            )
        }
        path.closeSubpath()
        return path
    }
}

// MARK: - Ornament cap

extension View {
    /// Over the holidays, sets a gold ornament cap and hook on top of this
    /// round view — a store's logo disc — so it hangs like a bauble.
    /// `diameter` is the disc's size; the cap scales with it.
    func holidayOrnamentCap(diameter: CGFloat) -> some View {
        overlay(alignment: .top) {
            if HolidaySeason.isActive {
                OrnamentCap(width: diameter * 0.3)
                    // Sit the cap's lower edge a little into the disc.
                    .offset(y: -diameter * 0.3 * 0.82)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
    }
}

/// The metal cap of a tree ornament with its wire hook. `width` is the cap's;
/// the whole thing stands about as tall as it is wide.
private struct OrnamentCap: View {
    let width: CGFloat

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        VStack(spacing: -width * 0.1) {
            Circle()
                .strokeBorder(goldDark, lineWidth: max(1.2, width * 0.12))
                .frame(width: width * 0.48, height: width * 0.48)
            RoundedRectangle(cornerRadius: width * 0.14, style: .continuous)
                .fill(
                    LinearGradient(
                        colors: [goldDark, goldLight, gold, goldDark],
                        startPoint: .leading,
                        endPoint: .trailing
                    )
                )
                .overlay(
                    // The crimped ridges a real cap has.
                    HStack(spacing: width * 0.14) {
                        ForEach(0..<4, id: \.self) { _ in
                            Rectangle()
                                .fill(goldDark.opacity(0.55))
                                .frame(width: max(0.6, width * 0.05))
                        }
                    }
                    .padding(.vertical, width * 0.08)
                )
                .frame(width: width, height: width * 0.56)
                .shadow(color: .black.opacity(colorScheme == .dark ? 0.4 : 0.18), radius: 1, y: 1)
        }
    }

    private var gold: Color { Color(red: 0.86, green: 0.68, blue: 0.28) }
    private var goldLight: Color { Color(red: 0.99, green: 0.90, blue: 0.60) }
    private var goldDark: Color { Color(red: 0.62, green: 0.46, blue: 0.14) }
}

#Preview {
    VStack(spacing: 40) {
        HolidayLightString()
            .padding(.horizontal)
        HolidayHolly()
            .frame(width: 40, height: 36)
        Circle()
            .fill(.teal)
            .frame(width: 58, height: 58)
            .holidayOrnamentCap(diameter: 58)
    }
    .padding()
}
