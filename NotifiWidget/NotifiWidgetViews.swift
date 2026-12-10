//
//  NotifiWidgetViews.swift
//  NotifiWidget
//
//  The widget wearing the app's look: the palette's canvas, store rows as
//  raised cards, tinted initial discs and accent count badges — the same shapes
//  and palette as the Stores list inside the app.
//
//  All three families draw the same view; only `WidgetMetrics` differs, so a
//  change to the row shape lands on every size at once.
//
//  How many stores fit isn't declared, it's measured: a family's widget is a
//  different height on every phone (a 4.7" device gives the medium widget 141pt
//  where a 6.9" gives 170), so the rows are handed the space that's left after
//  the header and count the cards that fit in it. Cards keep a fixed height on
//  every device — the slack buys another store rather than a taller widget.
//
//  The widget also turns off the system's content margins, so the canvas runs to
//  the edge and the padding below is the real padding.
//

import WidgetKit
import SwiftUI
import UIKit

// MARK: - Entry View (size dispatcher)

struct NotifiWidgetEntryView: View {
    let entry: StoreWidgetEntry

    @Environment(\.widgetFamily) private var widgetFamily
    @Environment(\.colorScheme) private var colorScheme

    private var metrics: WidgetMetrics {
        switch widgetFamily {
        case .systemMedium: return .medium
        case .systemLarge: return .large
        default: return .small
        }
    }

    private var isHoliday: Bool { WidgetHoliday.isActive(on: entry.date) }

    var body: some View {
        StoresWidgetView(stores: entry.stores, metrics: metrics)
            .environment(\.isHolidayWidget, isHoliday)
            .containerBackground(for: .widget) {
                ZStack {
                    OrganicPalette.canvas(colorScheme)
                    if isHoliday {
                        HolidayWidgetBackdrop(lightsInset: metrics.padding)
                    }
                }
            }
    }
}

// MARK: - Metrics

/// Everything that changes between the three families. Sizes are deliberately
/// conservative: each layout has to clear the shortest widget of its family
/// without clipping.
struct WidgetMetrics {
    // Container
    let padding: CGFloat
    let headerGap: CGFloat
    /// Between one store card and the next.
    let cardGap: CGFloat

    // Header
    let discSize: CGFloat
    let discGlyph: CGFloat
    let titleSize: CGFloat

    // Rows
    let avatarSize: CGFloat
    let nameSize: CGFloat
    let badgeSize: CGFloat
    let rowHPadding: CGFloat
    let rowVPadding: CGFloat
    let rowCorner: CGFloat
    /// Between the disc, the name and the badge inside a card.
    let rowSpacing: CGFloat
    let rowShadow: CGFloat

    // Empty state
    let emptyDisc: CGFloat
    let emptyGlyph: CGFloat
    let emptyTitleSize: CGFloat
    let emptyMessage: String?
    let emptyMessageSize: CGFloat

    var rowHeight: CGFloat { avatarSize + rowVPadding * 2 }

    /// How many cards fit in `height` — the overflow card counting as one of
    /// them. The last card sits flush against the bottom padding when the
    /// division comes out even.
    func slots(inRowsHeight height: CGFloat) -> Int {
        let pitch = rowHeight + cardGap
        guard pitch > 0 else { return 1 }
        return max(1, Int((height + cardGap) / pitch))
    }

    static let small = WidgetMetrics(
        padding: 12, headerGap: 6, cardGap: 6,
        discSize: 20, discGlyph: 10, titleSize: 13,
        avatarSize: 17, nameSize: 12, badgeSize: 10,
        rowHPadding: 8, rowVPadding: 4, rowCorner: 12, rowSpacing: 7, rowShadow: 0,
        emptyDisc: 44, emptyGlyph: 20, emptyTitleSize: 15,
        emptyMessage: nil, emptyMessageSize: 11
    )

    static let medium = WidgetMetrics(
        padding: 12, headerGap: 6, cardGap: 6,
        discSize: 20, discGlyph: 10, titleSize: 15,
        avatarSize: 18, nameSize: 13, badgeSize: 11,
        rowHPadding: 10, rowVPadding: 3, rowCorner: 13, rowSpacing: 8, rowShadow: 2,
        emptyDisc: 48, emptyGlyph: 22, emptyTitleSize: 17,
        emptyMessage: "Open Allim to add the stores you shop at.", emptyMessageSize: 12
    )

    static let large = WidgetMetrics(
        padding: 14, headerGap: 8, cardGap: 7,
        discSize: 30, discGlyph: 15, titleSize: 21,
        avatarSize: 24, nameSize: 15, badgeSize: 12,
        rowHPadding: 12, rowVPadding: 5, rowCorner: 16, rowSpacing: 10, rowShadow: 3,
        emptyDisc: 84, emptyGlyph: 38, emptyTitleSize: 24,
        emptyMessage: "Open Allim to add the stores you shop at.", emptyMessageSize: 14
    )
}

// MARK: - Widget Body

struct StoresWidgetView: View {
    let stores: [WidgetStoreData]
    let metrics: WidgetMetrics

    @Environment(\.isHolidayWidget) private var isHoliday

    var body: some View {
        VStack(alignment: .leading, spacing: metrics.headerGap) {
            WidgetHeader(metrics: metrics)

            if stores.isEmpty {
                WidgetEmptyState(metrics: metrics)
            } else {
                // The reader takes whatever the header left, which is exactly
                // the height the cards have to divide up.
                GeometryReader { geometry in
                    StoreStack(
                        stores: stores,
                        metrics: metrics,
                        slots: metrics.slots(inRowsHeight: geometry.size.height)
                    )
                }
            }
        }
        .padding(metrics.padding)
        // Room for the string of lights to hang clear of the header.
        .padding(.top, isHoliday ? 6 : 0)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
}

/// The stack of store cards, filling the slots it was measured for. One slot
/// goes to the overflow card when there are more stores than fit, so the tally
/// never costs height the layout didn't count.
private struct StoreStack: View {
    let stores: [WidgetStoreData]
    let metrics: WidgetMetrics
    let slots: Int

    private var displayed: [WidgetStoreData] {
        stores.count > slots ? Array(stores.prefix(slots - 1)) : stores
    }

    private var overflow: Int { stores.count - displayed.count }

    var body: some View {
        VStack(spacing: metrics.cardGap) {
            ForEach(Array(displayed.enumerated()), id: \.offset) { index, store in
                // The first card sits right under the header, where snow on
                // it was too cramped to read — only the cards below get some.
                StoreRow(store: store, metrics: metrics, catchesSnow: index > 0)
            }

            if overflow > 0 {
                OverflowRow(count: overflow, metrics: metrics)
            }

            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
}

// MARK: - Header

/// A terracotta storefront on a blush disc and the title in the display face —
/// the same header furniture the app's screens set beside their titles.
struct WidgetHeader: View {
    let metrics: WidgetMetrics

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.isHolidayWidget) private var isHoliday

    var body: some View {
        HStack(spacing: 7) {
            Image(systemName: "storefront")
                .font(.system(size: metrics.discGlyph, weight: .semibold))
                .foregroundColor(OrganicPalette.terracotta(colorScheme))
                .frame(width: metrics.discSize, height: metrics.discSize)
                .background(Circle().fill(OrganicPalette.blush(colorScheme)))
                .overlay(alignment: .topTrailing) {
                    if isHoliday {
                        HollySprig()
                            .frame(width: metrics.discSize * 0.62, height: metrics.discSize * 0.5)
                            .offset(x: metrics.discSize * 0.22, y: -metrics.discSize * 0.16)
                    }
                }

            Text("My Stores")
                .font(OrganicPalette.display(metrics.titleSize))
                .foregroundColor(OrganicPalette.ink(colorScheme))
                .lineLimit(1)
                .minimumScaleFactor(0.8)

            Spacer(minLength: 4)
        }
    }
}

// MARK: - Store Row

/// One store on its own card: the tinted initial disc the app gives a
/// store without a logo, its name in the body tier, and what's waiting there.
struct StoreRow: View {
    let store: WidgetStoreData
    let metrics: WidgetMetrics
    /// Whether this card gets the holiday snow on its top edge.
    var catchesSnow: Bool = true

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.isHolidayWidget) private var isHoliday

    var body: some View {
        HStack(spacing: metrics.rowSpacing) {
            StoreLogoDisc(store: store, size: metrics.avatarSize)

            Text(store.storeName)
                .font(OrganicPalette.body(metrics.nameSize, weight: .semibold))
                .foregroundColor(OrganicPalette.ink(colorScheme))
                .lineLimit(1)
                .truncationMode(.tail)

            Spacer(minLength: 4)

            // A store with nothing waiting stays quiet, as it does in the list.
            if store.reminderCount > 0 {
                CountBadge(count: store.reminderCount, fontSize: metrics.badgeSize)
            }
        }
        .padding(.horizontal, metrics.rowHPadding)
        .frame(height: metrics.rowHeight)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: metrics.rowCorner, style: .continuous)
                .fill(OrganicPalette.surface(colorScheme))
                .shadow(
                    color: OrganicPalette.shadow(colorScheme),
                    radius: metrics.rowShadow,
                    x: 0,
                    y: metrics.rowShadow / 2
                )
        )
        .overlay(alignment: .top) {
            if isHoliday && catchesSnow {
                WidgetSnowCap(seed: store.storeName, inset: metrics.rowCorner)
            }
        }
    }
}

/// The card that stands in for the stores that didn't fit. Same shape as a
/// store row so the stack keeps its rhythm, but in soft ink — it isn't a store,
/// it's a count of them.
struct OverflowRow: View {
    let count: Int
    let metrics: WidgetMetrics

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        HStack(spacing: metrics.rowSpacing) {
            Image(systemName: "ellipsis")
                .font(.system(size: metrics.avatarSize * 0.42, weight: .semibold))
                .foregroundColor(OrganicPalette.terracotta(colorScheme))
                .frame(width: metrics.avatarSize, height: metrics.avatarSize)
                .background(Circle().fill(OrganicPalette.blush(colorScheme)))

            Text("\(count) more store\(count == 1 ? "" : "s")")
                .font(OrganicPalette.body(metrics.nameSize))
                .foregroundColor(OrganicPalette.inkSoft(colorScheme))
                .lineLimit(1)

            Spacer(minLength: 0)
        }
        .padding(.horizontal, metrics.rowHPadding)
        .frame(height: metrics.rowHeight)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: metrics.rowCorner, style: .continuous)
                .fill(OrganicPalette.surface(colorScheme).opacity(0.6))
        )
    }
}

// MARK: - Store Logo Disc

/// The store's logo in a circle, as the app's rows draw it — falling back to
/// the tinted initial the avatars use when the app hasn't cached a logo for
/// this store, or hasn't exported it into the group container yet.
///
/// The file was downscaled on the way in, so reading it here is cheap enough to
/// do while the view builds; WidgetKit renders a timeline entry once.
struct StoreLogoDisc: View {
    let store: WidgetStoreData
    let size: CGFloat

    private var logo: UIImage? {
        store.logoFileName.flatMap(SharedContainer.logo(named:))
    }

    private var tint: OrganicAvatarTint {
        OrganicAvatarTint.forName(store.storeName)
    }

    private var initial: String {
        String(store.storeName.trimmingCharacters(in: .whitespaces).prefix(1))
            .uppercased()
    }

    var body: some View {
        if let logo {
            Image(uiImage: logo)
                .resizable()
                .scaledToFill()
                .frame(width: size, height: size)
                .clipShape(Circle())
        } else {
            Circle()
                .fill(tint.fill)
                .frame(width: size, height: size)
                .overlay(
                    Text(initial)
                        .font(OrganicPalette.title(size * 0.46))
                        .foregroundColor(tint.glyph)
                )
        }
    }
}

// MARK: - Count Badge

/// The filled capsule the app puts a number in. Takes the warm accent rather
/// than the brand teal: a badge is the widget saying something is waiting for
/// you, which is the one thing the accent is reserved for.
struct CountBadge: View {
    let count: Int
    let fontSize: CGFloat

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        Text("\(count)")
            .font(OrganicPalette.title(fontSize))
            .foregroundColor(OrganicPalette.onHighlight(colorScheme))
            .padding(.horizontal, 6)
            .padding(.vertical, 1)
            .background(Capsule().fill(OrganicPalette.highlight(colorScheme)))
    }
}

// MARK: - Empty State

/// The shape an empty screen takes in the app, shrunk to the widget: a glyph
/// inside a blush disc, a display line naming what's missing, and — where
/// there's room for it — a sentence of context.
struct WidgetEmptyState: View {
    let metrics: WidgetMetrics

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        VStack(spacing: 8) {
            Spacer(minLength: 0)

            Image(systemName: "cart")
                .font(.system(size: metrics.emptyGlyph, weight: .light))
                .foregroundColor(OrganicPalette.terracotta(colorScheme).opacity(0.55))
                .frame(width: metrics.emptyDisc, height: metrics.emptyDisc)
                .background(Circle().fill(OrganicPalette.blush(colorScheme)))

            Text("No stores yet")
                .font(OrganicPalette.display(metrics.emptyTitleSize))
                .foregroundColor(OrganicPalette.ink(colorScheme))
                .multilineTextAlignment(.center)

            if let message = metrics.emptyMessage {
                Text(message)
                    .font(OrganicPalette.body(metrics.emptyMessageSize))
                    .foregroundColor(OrganicPalette.inkSoft(colorScheme))
                    .multilineTextAlignment(.center)
            }

            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - Holiday decorations
//
// Over the holidays the widget dresses up to match the app: a string of
// lights along the top, snow drifting across the canvas and piled along the
// bottom, a sprig of holly on the header disc and a little snow settled on
// each store card. A widget can't animate, so it's all still — but laid out
// the same way on every refresh, since the scatter is seeded rather than
// random.

enum WidgetHoliday {
    /// December 1 through January 6, the same window the app uses.
    static func isActive(on date: Date) -> Bool {
        let parts = Calendar.current.dateComponents([.month, .day], from: date)
        guard let month = parts.month, let day = parts.day else { return false }
        return month == 12 || (month == 1 && day <= 6)
    }
}

private struct HolidayWidgetKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// Whether the entry being drawn falls in the holiday season.
    var isHolidayWidget: Bool {
        get { self[HolidayWidgetKey.self] }
        set { self[HolidayWidgetKey.self] = newValue }
    }
}

/// A tiny deterministic generator, so the snow lands in the same places on
/// every render of the same widget.
private struct SeededRandom {
    private var state: UInt64

    init(seed: String) {
        // FNV-1a — `hashValue` changes between launches, this doesn't.
        var hash: UInt64 = 0xcbf29ce484222325
        for byte in seed.utf8 {
            hash ^= UInt64(byte)
            hash = hash &* 0x100000001b3
        }
        state = hash == 0 ? 1 : hash
    }

    mutating func next() -> CGFloat {
        state = state &* 6364136223846793005 &+ 1442695040888963407
        return CGFloat(state >> 33) / CGFloat(UInt32.max >> 1)
    }
}

/// Everything behind the cards: falling snow, a drift along the bottom and
/// the string of lights across the top.
struct HolidayWidgetBackdrop: View {
    /// Matches the widget's padding so the lights hang inside its margin.
    let lightsInset: CGFloat

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        Canvas { context, size in
            drawFallingSnow(in: &context, size: size)
            drawDrift(in: &context, size: size)
            drawLights(in: &context, size: size)
        }
    }

    private var isDark: Bool { colorScheme == .dark }

    private func drawFallingSnow(in context: inout GraphicsContext, size: CGSize) {
        var random = SeededRandom(seed: "snow\(Int(size.width))x\(Int(size.height))")
        let count = Int(size.width * size.height / 900)
        for _ in 0..<count {
            let x = random.next() * size.width
            let y = random.next() * size.height
            let r = 0.8 + random.next() * 1.6
            let opacity = 0.45 + random.next() * 0.45
            context.fill(
                Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)),
                with: .color(.white.opacity(isDark ? opacity * 0.8 : opacity))
            )
        }
    }

    private func drawDrift(in context: inout GraphicsContext, size: CGSize) {
        var random = SeededRandom(seed: "drift\(Int(size.width))")
        var path = Path()
        let base = size.height
        path.move(to: CGPoint(x: 0, y: base))
        var x: CGFloat = 0
        path.addLine(to: CGPoint(x: 0, y: base - 5))
        while x < size.width {
            let span = 26 + random.next() * 30
            let peak = 5 + random.next() * 6
            let next = min(x + span, size.width)
            path.addQuadCurve(
                to: CGPoint(x: next, y: base - 4 - random.next() * 2),
                control: CGPoint(x: (x + next) / 2, y: base - peak * 2)
            )
            x = next
        }
        path.addLine(to: CGPoint(x: size.width, y: base))
        path.closeSubpath()

        let top = isDark ? Color(white: 0.9) : .white
        let bottom = isDark
            ? Color(red: 0.70, green: 0.78, blue: 0.86)
            : Color(red: 0.90, green: 0.94, blue: 0.98)
        context.fill(
            path,
            with: .linearGradient(
                Gradient(colors: [top, bottom]),
                startPoint: CGPoint(x: 0, y: base - 12),
                endPoint: CGPoint(x: 0, y: base)
            )
        )
    }

    private func drawLights(in context: inout GraphicsContext, size: CGSize) {
        // Clear of the widget's rounded corners, which would cut the ends off.
        let left = lightsInset + 4
        let right = size.width - lightsInset - 4
        let spans = max(3, Int((right - left) / 46))
        let spanWidth = (right - left) / CGFloat(spans)
        let top: CGFloat = 1
        let sag: CGFloat = 7

        // The wire, swagged between hooks.
        var wire = Path()
        wire.move(to: CGPoint(x: left, y: top))
        for index in 0..<spans {
            let start = left + CGFloat(index) * spanWidth
            wire.addQuadCurve(
                to: CGPoint(x: start + spanWidth, y: top),
                control: CGPoint(x: start + spanWidth / 2, y: top + sag * 2)
            )
        }
        context.stroke(
            wire,
            with: .color(isDark ? Color(red: 0.42, green: 0.55, blue: 0.45) : Color(red: 0.16, green: 0.32, blue: 0.22)),
            lineWidth: 1.1
        )

        // Bulbs along each swag.
        let colors: [Color] = [
            Color(red: 0.92, green: 0.20, blue: 0.22),   // red
            Color(red: 0.98, green: 0.76, blue: 0.20),   // gold
            Color(red: 0.16, green: 0.66, blue: 0.38),   // green
            Color(red: 0.22, green: 0.56, blue: 0.95),   // blue
        ]
        var colorIndex = 0
        for index in 0..<spans {
            let start = CGPoint(x: left + CGFloat(index) * spanWidth, y: top)
            let end = CGPoint(x: start.x + spanWidth, y: top)
            let control = CGPoint(x: start.x + spanWidth / 2, y: top + sag * 2)
            for t in [0.3, 0.7] as [CGFloat] {
                let point = CGPoint(
                    x: pow(1 - t, 2) * start.x + 2 * (1 - t) * t * control.x + t * t * end.x,
                    y: pow(1 - t, 2) * start.y + 2 * (1 - t) * t * control.y + t * t * end.y
                )
                let color = colors[colorIndex % colors.count]
                colorIndex += 1
                drawBulb(in: &context, at: point, color: color, tilt: t < 0.5 ? -0.25 : 0.25)
            }
        }
    }

    private func drawBulb(in context: inout GraphicsContext, at point: CGPoint, color: Color, tilt: CGFloat) {
        var bulb = context
        bulb.translateBy(x: point.x, y: point.y)
        bulb.rotate(by: .radians(Double(tilt)))

        // Glow.
        bulb.fill(
            Path(ellipseIn: CGRect(x: -5.5, y: -1, width: 11, height: 12)),
            with: .color(color.opacity(isDark ? 0.35 : 0.22))
        )
        // Socket.
        bulb.fill(
            Path(roundedRect: CGRect(x: -1.4, y: -0.5, width: 2.8, height: 2.4), cornerRadius: 0.6),
            with: .color(Color(white: isDark ? 0.55 : 0.3))
        )
        // Glass.
        bulb.fill(Path(ellipseIn: CGRect(x: -2.3, y: 1.6, width: 4.6, height: 6.4)), with: .color(color))
        // Shine.
        bulb.fill(
            Path(ellipseIn: CGRect(x: -1.3, y: 2.6, width: 1.2, height: 2)),
            with: .color(.white.opacity(0.7))
        )
    }
}

/// Two holly leaves and a cluster of berries.
struct HollySprig: View {
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        GeometryReader { proxy in
            let w = proxy.size.width
            let h = proxy.size.height
            let leaf = colorScheme == .dark
                ? Color(red: 0.28, green: 0.70, blue: 0.42)
                : Color(red: 0.10, green: 0.50, blue: 0.28)
            let berry = colorScheme == .dark
                ? Color(red: 1.0, green: 0.36, blue: 0.36)
                : Color(red: 0.86, green: 0.12, blue: 0.16)
            ZStack {
                HollyLeaf()
                    .fill(leaf)
                    .frame(width: w * 0.6, height: h * 0.5)
                    .rotationEffect(.degrees(-28))
                    .offset(x: -w * 0.2, y: h * 0.05)
                HollyLeaf()
                    .fill(leaf)
                    .frame(width: w * 0.6, height: h * 0.5)
                    .rotationEffect(.degrees(28))
                    .offset(x: w * 0.2, y: h * 0.05)
                ForEach(0..<3, id: \.self) { index in
                    let angle = Double(index) * 2 * .pi / 3 - .pi / 2
                    Circle()
                        .fill(berry)
                        .overlay(Circle().fill(.white.opacity(0.5)).frame(width: w * 0.06).offset(x: -w * 0.03, y: -w * 0.03))
                        .frame(width: w * 0.22, height: w * 0.22)
                        .offset(x: cos(angle) * w * 0.1, y: sin(angle) * w * 0.1 - h * 0.05)
                }
            }
            .frame(width: w, height: h)
        }
    }
}

/// A holly leaf: pointed at both ends with scalloped edges.
private struct HollyLeaf: Shape {
    func path(in rect: CGRect) -> Path {
        let w = rect.width
        let h = rect.height
        var path = Path()
        path.move(to: CGPoint(x: 0, y: h / 2))
        // Top edge, three scallops.
        for i in 0..<3 {
            let x0 = w * CGFloat(i) / 3
            let x1 = w * CGFloat(i + 1) / 3
            let rise = i == 1 ? h * 0.05 : h * 0.15
            path.addQuadCurve(
                to: CGPoint(x: x1, y: i == 2 ? h / 2 : rise),
                control: CGPoint(x: (x0 + x1) / 2, y: rise + h * 0.25)
            )
        }
        // Bottom edge back.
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

/// A little snow settled on a store card's top edge — a few soft mounds
/// whose spots are seeded by the store, so each card keeps its own pattern.
struct WidgetSnowCap: View {
    let seed: String
    /// Keeps the snow off the card's rounded corners.
    let inset: CGFloat

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        Canvas { context, size in
            var random = SeededRandom(seed: seed)
            let usable = size.width - inset * 2
            guard usable > 20 else { return }
            let baseline = size.height - 1.5

            // Mounds as bells; the tallest wins where they overlap.
            let bumpCount = min(3, 1 + Int(random.next() * 3))  // 1–3 mounds a card
            let bumps: [(x: CGFloat, half: CGFloat, height: CGFloat)] = (0..<bumpCount).map { _ in
                (inset + random.next() * usable, 10 + random.next() * 14, 3.2 + random.next() * 2.6)
            }
            func height(at x: CGFloat) -> CGFloat {
                bumps.reduce(0) { tallest, bump in
                    let t = (x - bump.x) / bump.half
                    guard abs(t) < 1 else { return tallest }
                    return max(tallest, bump.height * (cos(.pi * t) + 1) / 2)
                }
            }

            var path = Path()
            var run: [(CGFloat, CGFloat)] = []
            func close() {
                defer { run.removeAll() }
                guard let first = run.first, let last = run.last, run.count > 1 else { return }
                path.move(to: CGPoint(x: first.0, y: baseline))
                for (x, h) in run { path.addLine(to: CGPoint(x: x, y: baseline - h)) }
                path.addLine(to: CGPoint(x: last.0, y: baseline))
                for (x, h) in run.reversed() { path.addLine(to: CGPoint(x: x, y: baseline + min(h * 0.3, 1.5))) }
                path.closeSubpath()
            }
            var x: CGFloat = 0
            while x <= size.width {
                let h = height(at: x)
                if h > 0.2 { run.append((x, h)) } else { close() }
                x += 1
            }
            close()

            let isDark = colorScheme == .dark
            context.fill(
                path,
                with: .linearGradient(
                    Gradient(colors: isDark
                        ? [Color(white: 0.93), Color(red: 0.76, green: 0.83, blue: 0.90)]
                        : [.white, Color(red: 0.93, green: 0.96, blue: 0.99)]),
                    startPoint: CGPoint(x: 0, y: baseline - 5),
                    endPoint: CGPoint(x: 0, y: baseline + 1.5)
                )
            )
            context.stroke(
                path,
                with: .color(isDark ? .white.opacity(0.25) : Color(red: 0.55, green: 0.65, blue: 0.76).opacity(0.5)),
                lineWidth: 0.5
            )
        }
        .frame(height: 8)
        .offset(y: -6.5)
        .allowsHitTesting(false)
    }
}
