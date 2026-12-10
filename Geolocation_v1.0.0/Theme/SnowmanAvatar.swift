//
//  SnowmanAvatar.swift
//  Geolocation_v1.0.0
//
//  A tiny snowman that stands in for the Profile button's person glyph over
//  the holidays: a chubby little fellow in a knit beanie, striped scarf and
//  red mittens. He bobs on his base, tilts his head, his pom-pom wobbles,
//  one mitten waves now and then, and he blinks — small motions that stay
//  out of the way of the screen.
//

import SwiftUI

struct SnowmanAvatar: View {
    /// Width of the snowman. He's drawn on a 40 × 46 grid and scaled to fit.
    var size: CGFloat = 40

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        if reduceMotion {
            figure(time: 0)
        } else {
            TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
                figure(time: context.date.timeIntervalSinceReferenceDate)
            }
        }
    }

    // MARK: - Motion

    /// A soft hop: up a point and a half, settling back with a slight squash.
    private func bob(_ t: Double) -> Double { abs(sin(t * 2.0)) }

    /// The head leans side to side a little slower than he bobs.
    private func headTilt(_ t: Double) -> Double { sin(t * 1.3) * 7 }

    /// The pom-pom trails the head, so it swings a beat behind.
    private func pomSwing(_ t: Double) -> Double { sin(t * 1.3 - 0.8) * 1.4 }

    /// The right mitten waves for about a second every four and a half.
    private func wave(_ t: Double) -> Double {
        let phase = t.truncatingRemainder(dividingBy: 4.5)
        guard phase < 1.2 else { return 0 }
        return sin(phase / 1.2 * .pi * 3) * 4 * sin(phase / 1.2 * .pi)
    }

    /// Eyes close for a tenth of a second every three and a bit.
    private func isBlinking(_ t: Double) -> Bool {
        t.truncatingRemainder(dividingBy: 3.3) > 3.18
    }

    // MARK: - Drawing

    private func figure(time t: Double) -> some View {
        let s = size / 40
        let hop = bob(t)
        return ZStack {
            // Body, mittens and scarf.
            ZStack {
                mitten(s).offset(x: -12.5 * s, y: 11 * s)
                mitten(s).offset(x: 12.5 * s, y: (11 - wave(t)) * s)
                    .rotationEffect(.degrees(wave(t) * 4), anchor: .center)

                snowball(diameter: 25 * s).offset(y: 11 * s)

                VStack(spacing: 3.2 * s) {
                    Circle().fill(coal).frame(width: 2.2 * s, height: 2.2 * s)
                    Circle().fill(coal).frame(width: 2.2 * s, height: 2.2 * s)
                }
                .offset(y: 13 * s)

                scarf(s)
            }

            // Head, face and beanie lean together from the neck.
            ZStack {
                snowball(diameter: 21 * s).offset(y: -5 * s)
                face(t, s).offset(y: -4 * s)
                beanie(t, s)
            }
            .rotationEffect(.degrees(headTilt(t)), anchor: UnitPoint(x: 0.5, y: 0.6))
        }
        .frame(width: 40 * s, height: 46 * s)
        .scaleEffect(x: 1 + (1 - hop) * 0.03, y: 1 - (1 - hop) * 0.03, anchor: .bottom)
        .offset(y: -hop * 1.5 * s)
        .accessibilityHidden(true)
    }

    private func snowball(diameter: CGFloat) -> some View {
        Circle()
            .fill(snowFill)
            .overlay(Circle().strokeBorder(snowRim, lineWidth: 0.8))
            .frame(width: diameter, height: diameter)
    }

    private func mitten(_ s: CGFloat) -> some View {
        ZStack {
            Ellipse()
                .fill(mittenColor)
                .frame(width: 6 * s, height: 6.6 * s)
            // The thumb.
            Ellipse()
                .fill(mittenColor)
                .frame(width: 2.6 * s, height: 3.4 * s)
                .offset(x: -2.4 * s, y: 0.6 * s)
            // Knit cuff.
            Capsule()
                .fill(fur)
                .frame(width: 6 * s, height: 1.6 * s)
                .offset(y: 3.2 * s)
        }
    }

    private func scarf(_ s: CGFloat) -> some View {
        ZStack {
            Capsule()
                .fill(scarfColor)
                .frame(width: 19 * s, height: 4.2 * s)
            // Stripes knitted across the band.
            HStack(spacing: 3 * s) {
                ForEach(0..<4, id: \.self) { _ in
                    Rectangle().fill(scarfStripe).frame(width: 1.2 * s, height: 4.2 * s)
                }
            }
            .mask(Capsule().frame(width: 19 * s, height: 4.2 * s))

            // The tail hanging off one side.
            RoundedRectangle(cornerRadius: 1.2 * s)
                .fill(scarfColor)
                .overlay(
                    Rectangle().fill(scarfStripe).frame(height: 1.2 * s).offset(y: 1 * s)
                )
                .frame(width: 4.2 * s, height: 8 * s)
                .rotationEffect(.degrees(10))
                .offset(x: -5 * s, y: 5 * s)
        }
        .offset(y: 5 * s)
    }

    private func face(_ t: Double, _ s: CGFloat) -> some View {
        ZStack {
            HStack(spacing: 5.5 * s) {
                eye(blinking: isBlinking(t), s)
                eye(blinking: isBlinking(t), s)
            }
            .offset(y: -1.5 * s)

            CarrotShape()
                .fill(carrot)
                .frame(width: 5.5 * s, height: 2.6 * s)
                .offset(x: 2.8 * s, y: 1 * s)

            // A little coal smile.
            SmileShape()
                .stroke(coal, style: StrokeStyle(lineWidth: 1 * s, lineCap: .round))
                .frame(width: 5 * s, height: 1.8 * s)
                .offset(y: 4 * s)

            HStack(spacing: 10 * s) {
                Circle().fill(cheek).frame(width: 3 * s, height: 3 * s)
                Circle().fill(cheek).frame(width: 3 * s, height: 3 * s)
            }
            .offset(y: 2.2 * s)
        }
    }

    private func eye(blinking: Bool, _ s: CGFloat) -> some View {
        ZStack {
            Capsule()
                .fill(coal)
                .frame(width: 2.4 * s, height: blinking ? 0.5 * s : 3 * s)
            // A catch-light keeps the eyes lively.
            if !blinking {
                Circle()
                    .fill(Color.white.opacity(0.85))
                    .frame(width: 0.9 * s, height: 0.9 * s)
                    .offset(x: 0.4 * s, y: -0.6 * s)
            }
        }
    }

    private func beanie(_ t: Double, _ s: CGFloat) -> some View {
        ZStack {
            // Crown of the hat, over the top of the head.
            BeanieCrown()
                .fill(beanieColor)
                .frame(width: 18 * s, height: 9 * s)
                .offset(y: -15.5 * s)
            // A stripe across the crown.
            BeanieCrown()
                .fill(beanieStripe)
                .frame(width: 18 * s, height: 9 * s)
                .mask(Rectangle().frame(height: 1.6 * s).offset(y: 1.2 * s))
                .offset(y: -15.5 * s)
            // Folded knit band.
            Capsule()
                .fill(beanieColor)
                .overlay(Capsule().strokeBorder(Color.black.opacity(0.12), lineWidth: 0.5))
                .frame(width: 20 * s, height: 4.4 * s)
                .offset(y: -11 * s)
            // Pom-pom.
            Circle()
                .fill(fur)
                .overlay(Circle().strokeBorder(snowRim, lineWidth: 0.6))
                .frame(width: 6 * s, height: 6 * s)
                .offset(x: pomSwing(t) * s, y: -20.5 * s)
        }
    }

    // MARK: - Colors
    //
    // Light mode puts a white snowman on the wintry blue-grey canvas, so his
    // outline carries the shape. Dark mode keeps him a soft off-white so he
    // doesn't glare, and lifts the knitwear so it doesn't sink into the dark.

    private var isDark: Bool { colorScheme == .dark }

    private var snowFill: LinearGradient {
        LinearGradient(
            colors: isDark
                ? [Color(white: 0.95), Color(red: 0.78, green: 0.85, blue: 0.92)]
                : [.white, Color(red: 0.90, green: 0.94, blue: 0.98)],
            startPoint: .topLeading,
            endPoint: .bottomTrailing
        )
    }

    private var snowRim: Color {
        isDark ? Color.white.opacity(0.35) : Color(red: 0.50, green: 0.60, blue: 0.72).opacity(0.85)
    }

    private var coal: Color { Color(white: isDark ? 0.14 : 0.12) }
    private var carrot: Color { AllimColor.accent(colorScheme) }
    private var cheek: Color { Color(red: 1.0, green: 0.55, blue: 0.6).opacity(isDark ? 0.5 : 0.6) }
    private var fur: Color { isDark ? Color(white: 0.93) : .white }

    private var beanieColor: Color {
        isDark ? Color(red: 0.22, green: 0.66, blue: 0.42) : Color(red: 0.11, green: 0.52, blue: 0.31)
    }
    private var beanieStripe: Color {
        isDark ? Color(red: 0.95, green: 0.38, blue: 0.38) : Color(red: 0.82, green: 0.17, blue: 0.20)
    }
    private var scarfColor: Color {
        isDark ? Color(red: 0.95, green: 0.38, blue: 0.38) : Color(red: 0.82, green: 0.17, blue: 0.20)
    }
    private var scarfStripe: Color { fur }
    private var mittenColor: Color {
        isDark ? Color(red: 0.95, green: 0.38, blue: 0.38) : Color(red: 0.80, green: 0.15, blue: 0.18)
    }
}

/// The dome of a knit beanie: rounded on top, flat where the band sits.
private struct BeanieCrown: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.maxY))
        path.addCurve(
            to: CGPoint(x: rect.maxX, y: rect.maxY),
            control1: CGPoint(x: rect.minX, y: rect.minY - rect.height * 0.25),
            control2: CGPoint(x: rect.maxX, y: rect.minY - rect.height * 0.25)
        )
        path.closeSubpath()
        return path
    }
}

/// A carrot nose: round at the face, pointed at the tip.
private struct CarrotShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
        path.addQuadCurve(
            to: CGPoint(x: rect.minX, y: rect.minY),
            control: CGPoint(x: rect.minX - rect.height * 0.4, y: rect.midY)
        )
        return path
    }
}

/// A shallow upturned curve.
private struct SmileShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.minY))
        path.addQuadCurve(
            to: CGPoint(x: rect.maxX, y: rect.minY),
            control: CGPoint(x: rect.midX, y: rect.maxY * 1.6)
        )
        return path
    }
}

#Preview {
    HStack(spacing: 20) {
        SnowmanAvatar()
            .padding()
            .background(OrganicPalette.canvas(.light))
            .environment(\.colorScheme, .light)
        SnowmanAvatar()
            .padding()
            .background(OrganicPalette.canvas(.dark))
            .environment(\.colorScheme, .dark)
    }
}
