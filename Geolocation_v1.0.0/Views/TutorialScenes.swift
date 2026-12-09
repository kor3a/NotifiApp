//
//  TutorialScenes.swift
//  Geolocation_v1.0.0
//
//  The demos behind each tutorial chapter. Every scene is a short, looping
//  film of one idea in the app, acted out by an on-screen pointer on a mock of
//  the real screen — the user only watches. Nothing here reads or writes real
//  data, and each scene calls `onDone` once its first loop has played through.
//

import SwiftUI

// MARK: - Tutorial type

/// The tutorial's own voice, kept apart from the app's Commissioner so the tour
/// reads as a guide laid over the app rather than one more screen of it.
///
/// Besley, a Clarendon revival — the slab serif of old shop fascias and produce
/// price cards — sets the headlines. Atkinson Hyperlegible Next, drawn by the
/// Braille Institute for readers with low vision, sets everything read at
/// length. Both are bundled in `Fonts/` and registered under `UIAppFonts`.
///
/// The mock screens inside each demo deliberately keep the app's own type: they
/// are meant to look exactly like the screens the user is about to use.
enum TutorialType {
    private static func besley(_ weight: Font.Weight) -> String {
        switch weight {
        case .black: return "Besley-Black"
        case .heavy: return "Besley-ExtraBold"
        case .bold: return "Besley-Bold"
        default: return "Besley-SemiBold"
        }
    }

    private static func atkinson(_ weight: Font.Weight) -> String {
        switch weight {
        case .medium: return "AtkinsonHyperlegibleNext-Medium"
        case .semibold: return "AtkinsonHyperlegibleNext-SemiBold"
        case .bold, .heavy, .black: return "AtkinsonHyperlegibleNext-Bold"
        default: return "AtkinsonHyperlegibleNext-Regular"
        }
    }

    /// Page headlines and the chapter number.
    static func headline(_ size: CGFloat, weight: Font.Weight = .bold) -> Font {
        .custom(besley(weight), fixedSize: size)
    }

    /// Descriptions, captions, eyebrows and buttons.
    static func text(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        .custom(atkinson(weight), fixedSize: size)
    }
}

// MARK: - Shared pieces

/// A list item drawn as a chip, with the dot of the category it belongs to.
struct TutorialChip: View {
    let name: String
    let category: GroceryCategory
    /// Raised chips float on their own shadow; flat ones sit in a tray.
    var raised: Bool = false

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        HStack(spacing: 7) {
            Circle()
                .fill(category.palette.dot(colorScheme))
                .frame(width: 8, height: 8)
            Text(name)
                .font(TutorialType.text(14, weight: .semibold))
                .foregroundColor(OrganicPalette.ink(colorScheme))
                .lineLimit(1)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(
            Capsule()
                .fill(OrganicPalette.surfaceRaised(colorScheme))
                .shadow(
                    color: OrganicPalette.shadow(colorScheme),
                    radius: raised ? 10 : 3,
                    x: 0,
                    y: raised ? 5 : 1
                )
        )
        .overlay(Capsule().strokeBorder(OrganicPalette.outline(colorScheme), lineWidth: 1))
    }
}

// MARK: - Demo playback

/// The coordinate space a demo's controls are measured in.
private let demoSpace = "tutorialDemo"

/// Every demo is laid out at this width and scaled to fit the stage, so the
/// pointer's path lands on the same controls on every phone. The height grows
/// with the stage, down to `demoMinHeight`; a stage shorter than that is
/// letterboxed instead.
private let demoWidth: CGFloat = 340
private let demoMinHeight: CGFloat = 360

/// The shade laid over a demo's screen while a sheet or menu is up.
private let demoDim = Color.black.opacity(0.25)

private func demoPause(_ seconds: Double) async throws {
    try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
}

/// Plays `pass` over and over until the view goes away (which cancels the
/// task), calling `onFirstPass` once the first loop has finished.
@MainActor
private func playDemo(
    onFirstPass: @escaping () -> Void,
    pass: @MainActor () async throws -> Void
) async {
    var hasPlayed = false
    while !Task.isCancelled {
        do {
            try await pass()
        } catch {
            return
        }
        if !hasPlayed {
            hasPlayed = true
            onFirstPass()
        }
    }
}

/// Frames of the controls a demo's pointer can visit, keyed by name.
private struct DemoTargetsKey: PreferenceKey {
    static var defaultValue: [String: CGRect] = [:]

    static func reduce(value: inout [String: CGRect], nextValue: () -> [String: CGRect]) {
        value.merge(nextValue()) { $1 }
    }
}

private extension View {
    /// Names this view so the demo pointer can glide to it.
    func demoTarget(_ id: String) -> some View {
        background(
            GeometryReader { geo in
                Color.clear.preference(
                    key: DemoTargetsKey.self,
                    value: [id: geo.frame(in: .named(demoSpace))]
                )
            }
        )
    }
}

/// The pointer that acts out a demo. Scenes script it — move here, click,
/// hold — and it animates between the frames its scene has tagged.
@MainActor
@Observable
private final class DemoCursor {
    var point: CGPoint = .zero
    var isVisible = false
    var isPressed = false
    /// 0…1 while a touch-and-hold is filling.
    var holdProgress: CGFloat = 0
    var targets: [String: CGRect] = [:]

    static func glide(_ duration: Double) -> Animation {
        .timingCurve(0.45, 0, 0.2, 1, duration: duration)
    }

    func place(at point: CGPoint) {
        self.point = point
    }

    func show() {
        withAnimation(.easeOut(duration: 0.25)) { isVisible = true }
    }

    func hide() {
        withAnimation(.easeIn(duration: 0.25)) { isVisible = false }
    }

    func point(of id: String, anchor: UnitPoint = .center) -> CGPoint? {
        guard let frame = targets[id] else { return nil }
        return CGPoint(
            x: frame.minX + frame.width * anchor.x,
            y: frame.minY + frame.height * anchor.y
        )
    }

    func move(to id: String, anchor: UnitPoint = .center, duration: Double = 0.75) async throws {
        guard let target = point(of: id, anchor: anchor) else {
            try await demoPause(duration)
            return
        }
        try await move(to: target, duration: duration)
    }

    func move(to target: CGPoint, duration: Double = 0.75) async throws {
        withAnimation(Self.glide(duration)) { point = target }
        try await demoPause(duration)
    }

    func press() {
        withAnimation(.easeOut(duration: 0.1)) { isPressed = true }
    }

    func release() {
        withAnimation(.easeOut(duration: 0.25)) { isPressed = false }
    }

    func click() async throws {
        press()
        try await demoPause(0.14)
        release()
        try await demoPause(0.12)
    }

    /// Presses and holds, filling a ring around the tip, then lets go.
    func hold(for duration: Double) async throws {
        press()
        withAnimation(.linear(duration: duration)) { holdProgress = 1 }
        try await demoPause(duration)
        release()
        withAnimation(.easeOut(duration: 0.2)) { holdProgress = 0 }
    }
}

/// The pointing hand that acts out each demo: a white glove with a dark
/// outline, the classic "click here" hand.
private struct PointerHand: View {
    static let width: CGFloat = 28
    static let height: CGFloat = width * 223 / 199
    /// Where the fingertip sits inside the symbol's frame. The pointer's
    /// position is the fingertip, so taps land exactly where it points.
    static let tip = UnitPoint(x: 0.206, y: 0.085)

    var body: some View {
        Image(systemName: "hand.point.up.left.fill")
            .resizable()
            .foregroundStyle(Color.white)
            .overlay(
                Image(systemName: "hand.point.up.left")
                    .resizable()
                    .foregroundStyle(Color.black.opacity(0.85))
            )
            .frame(width: Self.width, height: Self.height)
    }
}

private struct DemoPointer: View {
    let cursor: DemoCursor

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        ZStack(alignment: .topLeading) {
            // The press, a soft disc that blooms under the tip.
            Circle()
                .fill(OrganicPalette.terracotta(colorScheme).opacity(0.3))
                .frame(width: 34, height: 34)
                .scaleEffect(cursor.isPressed ? 1 : 0.3)
                .opacity(cursor.isPressed ? 1 : 0)
                .offset(x: -17, y: -17)

            // Touch and hold, a ring that fills around the tip.
            Circle()
                .trim(from: 0, to: cursor.holdProgress)
                .stroke(
                    OrganicPalette.terracotta(colorScheme),
                    style: StrokeStyle(lineWidth: 3, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
                .frame(width: 40, height: 40)
                .offset(x: -20, y: -20)

            PointerHand()
                .scaleEffect(cursor.isPressed ? 0.86 : 1, anchor: PointerHand.tip)
                .shadow(color: .black.opacity(0.3), radius: 3, x: 0, y: 2)
                .offset(
                    x: -PointerHand.width * PointerHand.tip.x,
                    y: -PointerHand.height * PointerHand.tip.y
                )
        }
        .offset(x: cursor.point.x, y: cursor.point.y)
        .opacity(cursor.isVisible ? 1 : 0)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .allowsHitTesting(false)
    }
}

/// Lays a demo out at `demoWidth`, puts the pointer over it, and scales the
/// whole thing to fit whatever room the stage has.
private struct DemoScreen<Content: View>: View {
    let cursor: DemoCursor
    /// Shades the letterbox too, so a sheet's backdrop reaches the stage's
    /// edges when the demo doesn't.
    var isDimmed: Bool = false
    /// Builds the screen for the size it's laid out at.
    @ViewBuilder var content: (CGSize) -> Content

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        GeometryReader { geo in
            let widthScale = min(geo.size.width / demoWidth, 1.4)
            let size = CGSize(
                width: demoWidth,
                height: max(demoMinHeight, geo.size.height / max(widthScale, 0.01))
            )
            let scale = min(widthScale, geo.size.height / size.height)
            ZStack(alignment: .topLeading) {
                content(size)
                    .frame(width: size.width, height: size.height)
                    .background(OrganicPalette.canvas(colorScheme))
                DemoPointer(cursor: cursor)
            }
            .frame(width: size.width, height: size.height)
            .coordinateSpace(.named(demoSpace))
            .onPreferenceChange(DemoTargetsKey.self) { cursor.targets = $0 }
            .clipped()
            .scaleEffect(scale)
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .background(isDimmed ? demoDim : Color.clear)
        .background(OrganicPalette.canvas(colorScheme))
    }
}

/// A blinking text caret.
private struct DemoCaret: View {
    let color: Color

    var body: some View {
        TimelineView(.periodic(from: .now, by: 0.5)) { context in
            let isOn = Int(context.date.timeIntervalSinceReferenceDate * 2).isMultiple(of: 2)
            Rectangle()
                .fill(color)
                .frame(width: 2, height: 20)
                .opacity(isOn ? 1 : 0)
        }
    }
}

/// The grabber and rounded top of a sheet sliding up over a demo.
private struct DemoSheetBackground: View {
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28, style: .continuous)
            .fill(OrganicPalette.canvas(colorScheme))
            .shadow(color: Color.black.opacity(0.18), radius: 20, x: 0, y: -4)
            .overlay(alignment: .top) {
                Capsule()
                    .fill(OrganicPalette.outlineStrong(colorScheme))
                    .frame(width: 36, height: 5)
                    .padding(.top, 7)
            }
    }
}

// MARK: Mock list pieces

/// A grocery in the demos and the aisle Smart Category files it under.
private struct DemoGrocery: Identifiable, Equatable {
    let name: String
    let category: String
    var id: String { name }
}

/// The list screen's navigation bar: Auto Delete on the left, the store and
/// what's left on it in the middle, barcode and settings on the right.
private struct DemoListNavBar: View {
    let title: String
    let remaining: Int
    var autoDelete: Bool = false

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        ZStack {
            HStack(spacing: 0) {
                Image(systemName: autoDelete ? "trash.fill" : "trash")
                    .font(.system(size: 17))
                    .foregroundColor(
                        autoDelete ? OrganicPalette.rust(colorScheme) : OrganicPalette.inkSoft(colorScheme)
                    )
                    .contentTransition(.symbolEffect(.replace))
                    .frame(width: 44, height: 44)
                    .opacity(remaining > 0 ? 1 : 0)

                Spacer(minLength: 0)

                Image(systemName: "barcode")
                    .font(.system(size: 17))
                    .foregroundColor(OrganicPalette.terracotta(colorScheme))
                    .frame(width: 44, height: 44)

                Image(systemName: "gearshape")
                    .font(.system(size: 17))
                    .foregroundColor(OrganicPalette.terracotta(colorScheme))
                    .frame(width: 44, height: 44)
                    .demoTarget("gear")
            }

            VStack(spacing: 1) {
                Text(title)
                    .font(OrganicPalette.title(17))
                    .foregroundColor(OrganicPalette.ink(colorScheme))
                    .lineLimit(1)
                if remaining > 0 {
                    Text("\(remaining) reminder\(remaining == 1 ? "" : "s") remaining")
                        .font(.system(size: 12))
                        .foregroundColor(OrganicPalette.inkSoft(colorScheme))
                        .contentTransition(.numericText())
                }
            }
        }
        .padding(.horizontal, 6)
        .frame(height: 52)
    }
}

/// An aisle heading in the list: its colored glyph, its name and its count.
private struct DemoCategoryHeader: View {
    let category: String
    let count: Int

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let palette = GroceryCategory.matching(category).palette
        HStack(spacing: 10) {
            Image(systemName: CategoryIcon.symbol(for: category))
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(palette.label(colorScheme))
                .frame(width: 26, height: 26)
                .background(Circle().fill(palette.tint(colorScheme)))

            Text(category)
                .font(OrganicPalette.display(20))
                .foregroundColor(OrganicPalette.ink(colorScheme))

            OrganicCountBadge(count: count, fontSize: 12)

            Spacer(minLength: 0)

            Image(systemName: "chevron.down")
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(OrganicPalette.inkSoft(colorScheme))
        }
        .padding(.vertical, 4)
    }
}

/// One item in the list, drawn the way `ReminderItemView` draws it.
private struct DemoItemRow: View {
    let title: String
    var isOutOfStock: Bool = false
    var showsAutoDelete: Bool = false
    /// While Smart Category is still deciding where the item goes.
    var isSorting: Bool = false

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        HStack(spacing: 8) {
            if showsAutoDelete {
                Image(systemName: "trash")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(OrganicPalette.rust(colorScheme).opacity(0.8))
                    .frame(width: 20, height: 30)
                    .transition(.scale.combined(with: .opacity))
            }

            Image(systemName: isOutOfStock ? "xmark.square" : "square")
                .font(.system(size: 24))
                .foregroundColor(isOutOfStock ? OrganicPalette.rust(colorScheme) : OrganicPalette.ink(colorScheme))
                .contentTransition(.symbolEffect(.replace))
                .frame(width: 32, height: 32)

            Text(title)
                .font(OrganicPalette.body(17, weight: .semibold))
                .foregroundColor(OrganicPalette.ink(colorScheme))
                .lineLimit(1)

            Spacer(minLength: 0)

            if isSorting {
                HStack(spacing: 4) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 12, weight: .semibold))
                        .symbolEffect(.pulse)
                    Text("Sorting")
                        .font(OrganicPalette.title(12))
                }
                .foregroundColor(OrganicPalette.terracotta(colorScheme))
                .transition(.opacity)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 11)
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(OrganicPalette.surface(colorScheme))
        )
    }
}

/// Shows its one subview from the top while it fits, and pins it to the
/// bottom once it doesn't — a list that keeps its newest row in view the way
/// the real one scrolls to the add row.
private struct BottomPinnedOverflow: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        proposal.replacingUnspecifiedDimensions()
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let content = subviews.first else { return }
        let size = content.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
        let y = size.height > bounds.height ? bounds.maxY - size.height : bounds.minY
        content.place(
            at: CGPoint(x: bounds.minX, y: y),
            proposal: ProposedViewSize(width: bounds.width, height: size.height)
        )
    }
}

// MARK: - 01 · Add a store

/// + opens the menu, Add Store opens the search sheet, "Whole Foods" is typed
/// and added, and the store drops into the list.
struct TutorialAddStoreScene: View {
    let onDone: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @State private var cursor = DemoCursor()
    @State private var isMenuOpen = false
    @State private var isSheetOpen = false
    @State private var isFieldFocused = false
    @State private var query = ""
    @State private var isSearching = false
    @State private var showsResult = false
    @State private var isResultAdded = false
    @State private var isStoreAdded = false

    private let storeName = "Whole Foods Market"
    private let typedName = "Whole Foods"

    var body: some View {
        DemoScreen(cursor: cursor, isDimmed: isSheetOpen) { _ in
            ZStack(alignment: .bottomTrailing) {
                storesScreen

                if isMenuOpen {
                    fabMenu
                        .padding(20)
                        .transition(.scale(scale: 0.1, anchor: .bottomTrailing).combined(with: .opacity))
                } else {
                    fab
                        .padding(20)
                        .transition(.scale(scale: 0.5).combined(with: .opacity))
                }

                if isSheetOpen {
                    demoDim
                        .transition(.opacity)
                    addStoreSheet
                        .transition(.move(edge: .bottom))
                }
            }
        }
        .task { await playDemo(onFirstPass: onDone, pass: play) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Demo: the plus button opens a menu. Add Store opens a search, Whole Foods is typed and added, and Whole Foods Market appears in Stores."
        )
    }

    // MARK: Script

    @MainActor
    private func play() async throws {
        isMenuOpen = false
        isSheetOpen = false
        isFieldFocused = false
        query = ""
        isSearching = false
        showsResult = false
        isResultAdded = false
        isStoreAdded = false
        cursor.place(at: CGPoint(x: 150, y: 250))

        try await demoPause(0.5)
        cursor.show()
        try await demoPause(0.3)

        try await cursor.move(to: "fab")
        try await cursor.click()
        withAnimation(.spring(response: 0.4, dampingFraction: 0.8)) { isMenuOpen = true }
        try await demoPause(0.6)

        try await cursor.move(to: "menu.addStore", anchor: UnitPoint(x: 0.35, y: 0.5), duration: 0.55)
        try await cursor.click()
        withAnimation(.spring(response: 0.45, dampingFraction: 0.88)) {
            isMenuOpen = false
            isSheetOpen = true
        }
        try await demoPause(0.7)

        try await cursor.move(to: "search", anchor: UnitPoint(x: 0.42, y: 0.55))
        try await cursor.click()
        isFieldFocused = true
        try await demoPause(0.35)

        isSearching = true
        for character in typedName {
            query.append(character)
            try await demoPause(0.1)
        }
        try await demoPause(0.45)
        withAnimation(.easeOut(duration: 0.3)) {
            isSearching = false
            showsResult = true
        }
        try await demoPause(0.6)

        try await cursor.move(to: "result.add")
        try await cursor.click()
        withAnimation(.spring(response: 0.35, dampingFraction: 0.7)) { isResultAdded = true }
        try await demoPause(0.5)

        withAnimation(.spring(response: 0.45, dampingFraction: 0.9)) { isSheetOpen = false }
        try await demoPause(0.35)
        withAnimation(.spring(response: 0.5, dampingFraction: 0.72)) { isStoreAdded = true }
        try await demoPause(0.2)
        try await cursor.move(to: CGPoint(x: 255, y: 205), duration: 0.6)
        try await demoPause(2.2)

        cursor.hide()
        withAnimation(.easeInOut(duration: 0.4)) { isStoreAdded = false }
        try await demoPause(0.6)
    }

    // MARK: Stores

    private var storesScreen: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Stores")
                .font(OrganicPalette.display(32))
                .foregroundColor(OrganicPalette.ink(colorScheme))
                .padding(.top, 22)

            if isStoreAdded {
                StoreItemView(store: Store(name: storeName, reminderCount: 0))
                    .background(OrganicCardBackground(colorScheme: colorScheme))
                    .transition(
                        .asymmetric(
                            insertion: .scale(scale: 0.9, anchor: .top).combined(with: .opacity),
                            removal: .opacity
                        )
                    )
            } else {
                emptyCard
                    .transition(.asymmetric(insertion: .opacity, removal: .identity))
            }

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var emptyCard: some View {
        HStack(spacing: 12) {
            Image(systemName: "storefront")
                .font(.system(size: 18, weight: .semibold))
            Text("No stores yet")
                .font(OrganicPalette.title(15, weight: .semibold))
        }
        .foregroundColor(OrganicPalette.inkMuted(colorScheme))
        .frame(maxWidth: .infinity)
        .frame(height: 72)
        .background(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .strokeBorder(
                    OrganicPalette.outlineStrong(colorScheme),
                    style: StrokeStyle(lineWidth: 1.5, dash: [6, 5])
                )
        )
    }

    private var fab: some View {
        Circle()
            .fill(OrganicPalette.terracotta(colorScheme))
            .shadow(color: OrganicPalette.terracotta(colorScheme).opacity(0.4), radius: 11, x: 0, y: 5)
            .overlay(
                Image(systemName: "plus")
                    .font(.system(size: 24, weight: .semibold))
                    .foregroundColor(.white)
            )
            .frame(width: 60, height: 60)
            .demoTarget("fab")
    }

    private var fabMenu: some View {
        VStack(spacing: 10) {
            fabMenuItem(icon: "cart.badge.plus", title: "Add Store")
                .demoTarget("menu.addStore")
            fabMenuItem(icon: "list.bullet.rectangle", title: "Add Recipe")
            fabMenuItem(icon: "paintpalette", title: "Colors")
        }
    }

    private func fabMenuItem(icon: String, title: String) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 18, weight: .semibold))
                .foregroundColor(OrganicPalette.terracotta(colorScheme))
                .frame(width: 24)
            Text(title)
                .font(.system(size: 16, weight: .semibold))
                .foregroundColor(OrganicPalette.ink(colorScheme))
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 18)
        .frame(width: 210, height: 56)
        .background(OrganicCardBackground(colorScheme: colorScheme, cornerRadius: 20))
    }

    // MARK: Add a store sheet

    private var addStoreSheet: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Cancel")
                .font(.system(size: 17))
                .foregroundColor(OrganicPalette.terracotta(colorScheme))
                .padding(.top, 22)

            Text("Add a store")
                .font(OrganicPalette.display(28))
                .foregroundColor(OrganicPalette.ink(colorScheme))

            searchField
                .demoTarget("search")

            if showsResult {
                resultRow
                    .transition(.opacity.combined(with: .move(edge: .top)))
            } else if query.isEmpty {
                searchHint
                    .transition(.opacity)
            }

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(DemoSheetBackground())
        .padding(.top, 24)
    }

    private var searchField: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 16, weight: .semibold))
                .foregroundColor(OrganicPalette.inkSoft(colorScheme))

            HStack(spacing: 1) {
                if !query.isEmpty {
                    Text(query)
                        .foregroundColor(OrganicPalette.ink(colorScheme))
                }
                if isFieldFocused {
                    DemoCaret(color: OrganicPalette.terracotta(colorScheme))
                }
                if query.isEmpty {
                    Text("Store name")
                        .foregroundColor(OrganicPalette.inkSoft(colorScheme).opacity(0.8))
                }
            }
            .font(.system(size: 17))

            Spacer(minLength: 0)

            if isSearching {
                ProgressView()
                    .tint(OrganicPalette.terracotta(colorScheme))
            } else if !query.isEmpty {
                Image(systemName: "xmark.circle.fill")
                    .font(.system(size: 16))
                    .foregroundColor(OrganicPalette.inkSoft(colorScheme).opacity(0.7))
            }
        }
        .padding(.horizontal, 18)
        .frame(height: 54)
        .background(Capsule().fill(OrganicPalette.field(colorScheme)))
    }

    private var searchHint: some View {
        VStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 26, weight: .light))
                .foregroundColor(OrganicPalette.terracotta(colorScheme).opacity(0.55))
                .frame(width: 60, height: 60)
                .background(Circle().fill(OrganicPalette.blush(colorScheme)))

            Text("Search for nearby stores")
                .font(OrganicPalette.display(20))
                .foregroundColor(OrganicPalette.ink(colorScheme))

            Text("Type a store name to find locations near you.")
                .font(.system(size: 14))
                .foregroundColor(OrganicPalette.inkSoft(colorScheme))
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 12)
    }

    private var resultRow: some View {
        HStack(spacing: 14) {
            CachedLogoImage(storeName: storeName, size: 46)

            VStack(alignment: .leading, spacing: 3) {
                Text(storeName)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundColor(OrganicPalette.ink(colorScheme))
                    .lineLimit(1)

                Text("4 locations nearby")
                    .font(.system(size: 14))
                    .foregroundColor(OrganicPalette.inkSoft(colorScheme))

                HStack(spacing: 5) {
                    Image(systemName: "location.fill")
                        .font(.system(size: 10))
                    Text("Nearest: 0.8 mi")
                        .font(.system(size: 13))
                }
                .foregroundColor(OrganicPalette.terracotta(colorScheme))
            }

            Spacer(minLength: 8)

            Image(systemName: isResultAdded ? "checkmark.circle.fill" : "plus.circle.fill")
                .font(.system(size: 24))
                .foregroundColor(
                    isResultAdded ? OrganicPalette.sageInk(colorScheme) : OrganicPalette.terracotta(colorScheme)
                )
                .contentTransition(.symbolEffect(.replace))
                .demoTarget("result.add")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(OrganicCardBackground(colorScheme: colorScheme))
    }
}

// MARK: - 02 · Smart Category

/// The store's list, exactly as it looks in the app. Bananas, Whole Milk and
/// Sourdough bread are typed in one after another, and each is filed under its
/// aisle a moment after it lands.
struct TutorialSmartSortScene: View {
    let onDone: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @Namespace private var rows
    @State private var cursor = DemoCursor()
    @State private var sorted: [DemoGrocery] = []
    @State private var pending: DemoGrocery?
    @State private var draft = ""
    @State private var isAdding = false

    private let groceries = [
        DemoGrocery(name: "Bananas", category: "Produce"),
        DemoGrocery(name: "Whole Milk", category: "Dairy"),
        DemoGrocery(name: "Sourdough bread", category: "Bakery"),
    ]

    /// Aisles in the order their first item arrived.
    private var categories: [String] {
        var order: [String] = []
        for grocery in sorted where !order.contains(grocery.category) {
            order.append(grocery.category)
        }
        return order
    }

    private var isEmpty: Bool { sorted.isEmpty && pending == nil && !isAdding }

    var body: some View {
        DemoScreen(cursor: cursor) { _ in
            VStack(spacing: 0) {
                DemoListNavBar(title: "Whole Foods", remaining: sorted.count + (pending == nil ? 0 : 1))

                if isEmpty {
                    emptyState
                        .transition(.opacity)
                } else {
                    BottomPinnedOverflow {
                        list
                    }
                    .clipped()
                    .transition(.opacity)
                }
            }
        }
        .task { await playDemo(onFirstPass: onDone, pass: play) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Demo: Bananas, Whole Milk and Sourdough bread are typed into the list. Smart Category files them under Produce, Dairy and Bakery."
        )
    }

    // MARK: Script

    @MainActor
    private func play() async throws {
        sorted = []
        pending = nil
        draft = ""
        isAdding = false
        cursor.place(at: CGPoint(x: 210, y: 330))

        try await demoPause(0.5)
        cursor.show()
        try await demoPause(0.2)

        try await cursor.move(to: "addItem")
        try await cursor.click()
        withAnimation(.spring(response: 0.45, dampingFraction: 0.85)) { isAdding = true }
        // Out of the way of the words being typed.
        try await cursor.move(to: CGPoint(x: 300, y: 380), duration: 0.5)
        try await demoPause(0.2)

        for grocery in groceries {
            for character in grocery.name {
                draft.append(character)
                try await demoPause(0.075)
            }
            try await demoPause(0.35)
            withAnimation(.spring(response: 0.4, dampingFraction: 0.85)) {
                pending = grocery
                draft = ""
            }
            try await demoPause(1.0)
            withAnimation(.spring(response: 0.6, dampingFraction: 0.82)) {
                sorted.append(grocery)
                pending = nil
            }
            try await demoPause(0.8)
        }

        withAnimation(.easeInOut(duration: 0.3)) { isAdding = false }
        try await demoPause(2.4)

        cursor.hide()
        withAnimation(.easeInOut(duration: 0.45)) { sorted = [] }
        try await demoPause(0.7)
    }

    // MARK: Views

    private var list: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(categories, id: \.self) { category in
                let items = sorted.filter { $0.category == category }
                DemoCategoryHeader(category: category, count: items.count)
                    .transition(.opacity.combined(with: .scale(scale: 0.95, anchor: .leading)))
                ForEach(items) { grocery in
                    DemoItemRow(title: grocery.name)
                        .matchedGeometryEffect(id: grocery.id, in: rows)
                }
            }

            if let pending {
                DemoItemRow(title: pending.name, isSorting: true)
                    .matchedGeometryEffect(id: pending.id, in: rows)
                    .transition(.opacity.combined(with: .scale(scale: 0.96)))
            }

            addRow
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, 14)
    }

    @ViewBuilder
    private var addRow: some View {
        if isAdding {
            HStack(spacing: 8) {
                Image(systemName: "square")
                    .font(.system(size: 24))
                    .foregroundColor(OrganicPalette.inkSoft(colorScheme).opacity(0.5))
                    .frame(width: 32, height: 32)

                HStack(spacing: 1) {
                    if !draft.isEmpty {
                        Text(draft)
                            .foregroundColor(OrganicPalette.ink(colorScheme))
                    }
                    DemoCaret(color: OrganicPalette.terracotta(colorScheme))
                    if draft.isEmpty {
                        Text("What do you need?")
                            .foregroundColor(OrganicPalette.inkSoft(colorScheme).opacity(0.8))
                    }
                }
                .font(.system(size: 17, weight: .semibold))
                .lineLimit(1)

                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 11)
            .background(
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .fill(OrganicPalette.surface(colorScheme))
            )
        } else {
            HStack(spacing: 10) {
                Image(systemName: "plus")
                    .font(.system(size: 15, weight: .bold))
                Text("Add item")
                    .font(.system(size: 17, weight: .semibold))
                Spacer(minLength: 0)
            }
            .foregroundColor(OrganicPalette.terracotta(colorScheme))
            .padding(.horizontal, 16)
            .padding(.vertical, 15)
            .background(
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .strokeBorder(
                        OrganicPalette.terracotta(colorScheme).opacity(0.35),
                        style: StrokeStyle(lineWidth: 1.5, dash: [6, 5])
                    )
            )
        }
    }

    private var emptyState: some View {
        VStack(spacing: 12) {
            Spacer(minLength: 0)

            Image(systemName: "checklist")
                .font(.system(size: 30, weight: .light))
                .foregroundColor(OrganicPalette.terracotta(colorScheme).opacity(0.6))
                .frame(width: 72, height: 72)
                .background(Circle().fill(OrganicPalette.blush(colorScheme)))

            Text("Nothing on the list")
                .font(OrganicPalette.display(22))
                .foregroundColor(OrganicPalette.ink(colorScheme))

            Text("Add what you need at Whole Foods and it will be waiting for you when you get there.")
                .font(OrganicPalette.body(15))
                .foregroundColor(OrganicPalette.inkSoft(colorScheme))
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 24)

            Text("Add an item")
                .font(OrganicPalette.title(16))
                .foregroundColor(OrganicPalette.onTerracotta(colorScheme))
                .padding(.horizontal, 24)
                .frame(height: 46)
                .background(Capsule().fill(OrganicPalette.terracotta(colorScheme)))
                .demoTarget("addItem")
                .padding(.top, 4)

            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity)
        .padding(.bottom, 30)
    }
}

// MARK: - 03 · Nearby alerts

/// You walk the streets toward a saved store; the moment you cross into the
/// ring around it, the "You're near" notification drops in.
struct TutorialNearbyScene: View {
    let onDone: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @State private var progress: CGFloat = 0
    @State private var isInside = false
    @State private var showsWalker = false

    /// The walk, in fractions of the map: up the diagonal street, then right
    /// along the main road to the store's door.
    private static let route: [CGPoint] = [
        CGPoint(x: 0.05, y: 0.928),
        CGPoint(x: 0.44, y: 0.52),
        CGPoint(x: 0.575, y: 0.52),
    ]

    private static let walkDuration: Double = 4.2

    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            let store = CGPoint(x: size.width * 0.64, y: size.height * 0.52)
            let radius = min(size.width, size.height) * 0.27
            let points = Self.route.map { CGPoint(x: $0.x * size.width, y: $0.y * size.height) }

            ZStack {
                map

                // The area Allim watches around the store.
                Circle()
                    .fill(OrganicPalette.highlightWash(colorScheme).opacity(isInside ? 0.95 : 0.5))
                    .overlay(
                        Circle().strokeBorder(
                            OrganicPalette.highlight(colorScheme),
                            style: StrokeStyle(lineWidth: 2, dash: isInside ? [] : [7, 6])
                        )
                    )
                    .frame(width: radius * 2, height: radius * 2)
                    .scaleEffect(isInside ? 1.06 : 1)
                    .position(store)

                // The way walked so far.
                RouteShape(points: points)
                    .trim(from: 0, to: progress)
                    .stroke(
                        OrganicPalette.terracotta(colorScheme).opacity(0.7),
                        style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round, dash: [1, 8])
                    )
                    .opacity(showsWalker ? 1 : 0)

                storePin
                    .position(x: store.x, y: store.y + 8)

                youDot
                    .modifier(FollowRoute(points: points, progress: progress))
                    .opacity(showsWalker ? 1 : 0)

                if isInside {
                    banner
                        .padding(12)
                        .frame(maxHeight: .infinity, alignment: .top)
                        .transition(.move(edge: .top).combined(with: .opacity))
                }
            }
            .task(id: size) {
                let entry = Self.entryFraction(points: points, store: store, radius: radius)
                await playDemo(onFirstPass: onDone) {
                    try await play(entry: entry)
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Demo: you walk along the streets toward Whole Foods. As you enter the area around it, a notification arrives: You're near Whole Foods."
        )
    }

    @MainActor
    private func play(entry: CGFloat) async throws {
        progress = 0
        isInside = false
        try await demoPause(0.3)
        withAnimation(.easeOut(duration: 0.3)) { showsWalker = true }
        try await demoPause(0.6)

        let duration = Self.walkDuration
        withAnimation(.linear(duration: duration)) { progress = 1 }
        try await demoPause(duration * Double(entry))
        withAnimation(.spring(response: 0.45, dampingFraction: 0.75)) { isInside = true }
        try await demoPause(duration * Double(1 - entry))
        try await demoPause(2.6)

        withAnimation(.easeInOut(duration: 0.4)) {
            isInside = false
            showsWalker = false
        }
        try await demoPause(0.7)
    }

    /// How far along the route the walker first steps inside the ring.
    private static func entryFraction(points: [CGPoint], store: CGPoint, radius: CGFloat) -> CGFloat {
        let steps = 200
        for step in 0...steps {
            let fraction = CGFloat(step) / CGFloat(steps)
            let point = FollowRoute.point(along: points, at: fraction)
            if hypot(point.x - store.x, point.y - store.y) < radius {
                return fraction
            }
        }
        return 1
    }

    /// A few streets and a park — enough to read as a map without being one.
    private var map: some View {
        let road = OrganicPalette.surface(colorScheme)
        let park = OrganicPalette.sage(colorScheme)
        return Canvas { context, size in
            context.fill(
                Path(CGRect(origin: .zero, size: size)),
                with: .color(OrganicPalette.field(colorScheme))
            )

            let parkRect = CGRect(
                x: size.width * 0.06, y: size.height * 0.1,
                width: size.width * 0.3, height: size.height * 0.34
            )
            context.fill(Path(roundedRect: parkRect, cornerRadius: 18), with: .color(park))

            var roads = Path()
            for fraction in [0.52, 0.94] {
                roads.move(to: CGPoint(x: 0, y: size.height * fraction))
                roads.addLine(to: CGPoint(x: size.width, y: size.height * fraction))
            }
            for fraction in [0.44, 0.93] {
                roads.move(to: CGPoint(x: size.width * fraction, y: 0))
                roads.addLine(to: CGPoint(x: size.width * fraction, y: size.height))
            }
            roads.move(to: CGPoint(x: 0, y: size.height * 0.98))
            roads.addLine(to: CGPoint(x: size.width * 0.44, y: size.height * 0.52))
            context.stroke(roads, with: .color(road), style: StrokeStyle(lineWidth: 13, lineCap: .round))
        }
    }

    private var storePin: some View {
        VStack(spacing: 4) {
            Image(systemName: "storefront.fill")
                .font(.system(size: 17, weight: .semibold))
                .foregroundColor(OrganicPalette.onTerracotta(colorScheme))
                .frame(width: 42, height: 42)
                .background(Circle().fill(OrganicPalette.terracotta(colorScheme)))
            Text("Whole Foods")
                .font(OrganicPalette.title(11))
                .foregroundColor(OrganicPalette.ink(colorScheme))
                .padding(.horizontal, 7)
                .padding(.vertical, 2)
                .background(Capsule().fill(OrganicPalette.surfaceRaised(colorScheme)))
        }
    }

    private var youDot: some View {
        Circle()
            .fill(OrganicPalette.ink(colorScheme))
            .frame(width: 24, height: 24)
            .overlay(Circle().strokeBorder(OrganicPalette.surfaceRaised(colorScheme), lineWidth: 4))
            .shadow(color: OrganicPalette.shadow(colorScheme), radius: 6, x: 0, y: 3)
    }

    private var banner: some View {
        HStack(spacing: 10) {
            Image(systemName: "bell.fill")
                .font(.system(size: 15, weight: .semibold))
                .foregroundColor(OrganicPalette.onHighlight(colorScheme))
                .frame(width: 36, height: 36)
                .background(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(OrganicPalette.highlight(colorScheme))
                )

            VStack(alignment: .leading, spacing: 1) {
                Text("You're near Whole Foods")
                    .font(OrganicPalette.title(14))
                    .foregroundColor(OrganicPalette.ink(colorScheme))
                Text("3 items waiting: Bananas, Whole Milk…")
                    .font(OrganicPalette.body(12))
                    .foregroundColor(OrganicPalette.inkSoft(colorScheme))
                    .lineLimit(1)
            }

            Spacer(minLength: 0)

            Text("now")
                .font(OrganicPalette.body(11))
                .foregroundColor(OrganicPalette.inkMuted(colorScheme))
        }
        .padding(10)
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(OrganicPalette.surfaceRaised(colorScheme))
                .shadow(color: OrganicPalette.shadow(colorScheme), radius: 14, x: 0, y: 6)
        )
    }
}

/// The streets walked, as one line through the route's corners.
private struct RouteShape: Shape {
    let points: [CGPoint]

    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.addLines(points)
        return path
    }
}

/// Places a view at `progress` (0…1) of the way along a polyline, measured by
/// distance so the walker keeps a steady pace around corners.
private struct FollowRoute: ViewModifier, Animatable {
    let points: [CGPoint]
    var progress: CGFloat

    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func body(content: Content) -> some View {
        content.position(Self.point(along: points, at: progress))
    }

    static func point(along points: [CGPoint], at progress: CGFloat) -> CGPoint {
        guard let first = points.first else { return .zero }
        let segments = zip(points, points.dropFirst()).map { ($0, $1, hypot($1.x - $0.x, $1.y - $0.y)) }
        let total = segments.reduce(0) { $0 + $1.2 }
        guard total > 0 else { return first }
        var remaining = min(max(progress, 0), 1) * total
        for (start, end, length) in segments {
            if remaining <= length {
                let t = length > 0 ? remaining / length : 0
                return CGPoint(x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t)
            }
            remaining -= length
        }
        return points.last ?? first
    }
}

// MARK: - 04 · Shortcuts

/// Bananas is touched and held, its menu opens and it's marked out of stock;
/// then the gear opens the list's settings and Auto Delete is turned on.
struct TutorialShortcutsScene: View {
    let onDone: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @State private var cursor = DemoCursor()
    @State private var pressing: String?
    /// The item whose touch-and-hold menu is open.
    @State private var heldItem: String?
    @State private var hoveredAction: String?
    @State private var outOfStock: Set<String> = []
    @State private var isSettingsOpen = false
    @State private var autoDelete = false

    private static let menuRowHeight: CGFloat = 42
    private static var menuHeight: CGFloat { menuRowHeight * 5 + 4 }

    private let menuActions: [(title: String, icon: String)] = [
        ("Out of Stock", "xmark.circle"),
        ("Move to Store", "arrow.right.square"),
        ("Add Photos", "photo.on.rectangle.angled"),
        ("Add Quantity", "number"),
        ("Change Category", "tag"),
    ]

    var body: some View {
        DemoScreen(cursor: cursor, isDimmed: heldItem != nil || isSettingsOpen) { size in
            ZStack(alignment: .topLeading) {
                VStack(spacing: 0) {
                    DemoListNavBar(title: "Whole Foods", remaining: 3, autoDelete: autoDelete)

                    VStack(alignment: .leading, spacing: 8) {
                        DemoCategoryHeader(category: "Produce", count: 2)
                        row("Bananas")
                        row("Spinach")
                        DemoCategoryHeader(category: "Dairy", count: 1)
                            .padding(.top, 4)
                        row("Whole Milk")
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 6)

                    Spacer(minLength: 0)
                }

                if let heldItem, let frame = cursor.targets["row.\(heldItem)"] {
                    demoDim
                        .transition(.opacity)

                    VStack(alignment: .leading, spacing: 10) {
                        DemoItemRow(
                            title: heldItem,
                            isOutOfStock: outOfStock.contains(heldItem),
                            showsAutoDelete: autoDelete
                        )
                        .frame(width: frame.width)
                        .shadow(color: Color.black.opacity(0.2), radius: 14, x: 0, y: 6)

                        contextMenu
                    }
                    // Like the system menu, rise when there isn't room below.
                    .offset(
                        x: frame.minX,
                        y: min(frame.minY, size.height - frame.height - 10 - Self.menuHeight - 10)
                    )
                    .transition(.scale(scale: 0.92, anchor: .top).combined(with: .opacity))
                }

                if isSettingsOpen {
                    demoDim
                        .transition(.opacity)
                    settingsSheet
                        .frame(maxHeight: .infinity, alignment: .bottom)
                        .transition(.move(edge: .bottom))
                }
            }
        }
        .task { await playDemo(onFirstPass: onDone, pass: play) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Demo: touching and holding Bananas opens a menu to mark it out of stock, move it to another store or add photos. The gear button opens the list's settings, where Auto Delete is turned on."
        )
    }

    // MARK: Script

    @MainActor
    private func play() async throws {
        pressing = nil
        heldItem = nil
        hoveredAction = nil
        outOfStock = []
        isSettingsOpen = false
        autoDelete = false
        cursor.place(at: CGPoint(x: 240, y: 330))

        try await demoPause(0.5)
        cursor.show()
        try await demoPause(0.2)

        try await cursor.move(to: "row.Bananas", anchor: UnitPoint(x: 0.5, y: 0.55))
        withAnimation(.spring(response: 0.3, dampingFraction: 0.7)) { pressing = "Bananas" }
        try await cursor.hold(for: 0.7)
        withAnimation(.spring(response: 0.35, dampingFraction: 0.8)) {
            pressing = nil
            heldItem = "Bananas"
        }
        try await demoPause(0.6)

        // Point out what's in the menu before picking from it.
        for title in ["Move to Store", "Add Photos"] {
            try await cursor.move(to: "menu.\(title)", anchor: UnitPoint(x: 0.4, y: 0.5), duration: 0.4)
            withAnimation(.easeOut(duration: 0.15)) { hoveredAction = title }
            try await demoPause(0.5)
        }
        try await cursor.move(to: "menu.Out of Stock", anchor: UnitPoint(x: 0.4, y: 0.5), duration: 0.45)
        withAnimation(.easeOut(duration: 0.15)) { hoveredAction = "Out of Stock" }
        try await cursor.click()
        withAnimation(.spring(response: 0.35, dampingFraction: 0.85)) {
            outOfStock.insert("Bananas")
            heldItem = nil
            hoveredAction = nil
        }
        try await demoPause(1.0)

        try await cursor.move(to: "gear")
        try await cursor.click()
        withAnimation(.spring(response: 0.45, dampingFraction: 0.88)) { isSettingsOpen = true }
        try await demoPause(0.8)

        try await cursor.move(to: "toggle.autoDelete")
        try await cursor.click()
        withAnimation(.spring(response: 0.35, dampingFraction: 0.8)) { autoDelete = true }
        try await demoPause(0.9)

        try await cursor.move(to: "settings.done")
        try await cursor.click()
        withAnimation(.spring(response: 0.45, dampingFraction: 0.9)) { isSettingsOpen = false }
        try await cursor.move(to: CGPoint(x: 250, y: 360), duration: 0.6)
        try await demoPause(1.6)

        cursor.hide()
        withAnimation(.easeInOut(duration: 0.4)) {
            outOfStock = []
            autoDelete = false
        }
        try await demoPause(0.7)
    }

    // MARK: Rows

    private func row(_ title: String) -> some View {
        DemoItemRow(
            title: title,
            isOutOfStock: outOfStock.contains(title),
            showsAutoDelete: autoDelete
        )
        .scaleEffect(pressing == title ? 0.96 : 1)
        .opacity(heldItem == title ? 0 : 1)
        .demoTarget("row.\(title)")
    }

    // MARK: Touch-and-hold menu

    private var contextMenu: some View {
        VStack(spacing: 0) {
            ForEach(Array(menuActions.enumerated()), id: \.element.title) { index, action in
                HStack {
                    Text(action.title)
                        .font(.system(size: 16))
                    Spacer(minLength: 0)
                    if action.title == "Move to Store" {
                        Image(systemName: "chevron.right")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(OrganicPalette.inkSoft(colorScheme))
                    }
                    Image(systemName: action.icon)
                        .font(.system(size: 15))
                        .frame(width: 22)
                }
                .foregroundColor(OrganicPalette.ink(colorScheme))
                .padding(.horizontal, 16)
                .frame(height: Self.menuRowHeight)
                .background(
                    hoveredAction == action.title ? OrganicPalette.field(colorScheme) : Color.clear
                )
                .demoTarget("menu.\(action.title)")

                if index < menuActions.count - 1 {
                    Rectangle()
                        .fill(OrganicPalette.divider(colorScheme))
                        .frame(height: 1)
                }
            }
        }
        .frame(width: 240)
        .background(OrganicPalette.surfaceRaised(colorScheme))
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .shadow(color: Color.black.opacity(0.22), radius: 22, x: 0, y: 10)
    }

    // MARK: Settings sheet

    private var settingsSheet: some View {
        VStack(spacing: 12) {
            ZStack {
                Text("Settings")
                    .font(OrganicPalette.title(17))
                    .foregroundColor(OrganicPalette.ink(colorScheme))
                HStack {
                    Spacer(minLength: 0)
                    Text("Done")
                        .font(OrganicPalette.title(16))
                        .foregroundColor(OrganicPalette.terracotta(colorScheme))
                        .padding(.vertical, 6)
                        .demoTarget("settings.done")
                }
            }
            .padding(.top, 20)
            .padding(.horizontal, 4)

            VStack(spacing: 0) {
                settingsRow(
                    icon: autoDelete ? "trash.fill" : "trash",
                    iconTint: autoDelete ? OrganicPalette.rust(colorScheme) : nil,
                    title: "Auto Delete",
                    subtitle: "Delete checked items automatically",
                    toggle: autoDelete,
                    target: "toggle.autoDelete"
                )
                settingsDivider
                settingsRow(
                    icon: "sparkles",
                    title: "Smart Category",
                    subtitle: "Sort new items into aisles",
                    toggle: true
                )
                settingsDivider
                settingsRow(
                    icon: "fork.knife",
                    title: "Recipes",
                    subtitle: "Add ingredients from a saved recipe"
                )
                settingsDivider
                settingsRow(
                    icon: "clock.arrow.circlepath",
                    title: "History",
                    subtitle: "Checked-off items no longer in the list"
                )
            }
            .background(
                RoundedRectangle(cornerRadius: 24, style: .continuous)
                    .fill(OrganicPalette.surface(colorScheme))
            )

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16)
        .frame(maxWidth: .infinity)
        .frame(height: 310)
        .background(DemoSheetBackground())
    }

    private var settingsDivider: some View {
        Rectangle()
            .fill(OrganicPalette.divider(colorScheme))
            .frame(height: 1)
            .padding(.leading, 58)
    }

    /// One settings row; a nil `toggle` draws a chevron instead of a switch.
    private func settingsRow(
        icon: String,
        iconTint: Color? = nil,
        title: String,
        subtitle: String,
        toggle: Bool? = nil,
        target: String? = nil
    ) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 14, weight: .semibold))
                .foregroundColor(iconTint ?? OrganicPalette.terracotta(colorScheme))
                .contentTransition(.symbolEffect(.replace))
                .frame(width: 32, height: 32)
                .background(Circle().fill(OrganicPalette.blush(colorScheme)))

            VStack(alignment: .leading, spacing: 1) {
                Text(title)
                    .font(OrganicPalette.title(15, weight: .semibold))
                    .foregroundColor(OrganicPalette.ink(colorScheme))
                Text(subtitle)
                    .font(OrganicPalette.body(12))
                    .foregroundColor(OrganicPalette.inkSoft(colorScheme))
                    .lineLimit(1)
            }

            Spacer(minLength: 4)

            if let toggle {
                DemoSwitch(isOn: toggle)
                    .demoTarget(target ?? "toggle.\(title)")
            } else {
                Image(systemName: "chevron.right")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(OrganicPalette.inkMuted(colorScheme))
            }
        }
        .padding(.horizontal, 14)
        .frame(height: 56)
    }
}

/// A switch that only ever changes when the demo flips it.
private struct DemoSwitch: View {
    let isOn: Bool

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        Capsule()
            .fill(isOn ? OrganicPalette.terracotta(colorScheme) : OrganicPalette.outlineStrong(colorScheme))
            .frame(width: 46, height: 28)
            .overlay(alignment: isOn ? .trailing : .leading) {
                Circle()
                    .fill(Color.white)
                    .shadow(color: Color.black.opacity(0.15), radius: 2, x: 0, y: 1)
                    .padding(2.5)
            }
    }
}

// MARK: - 05 · Sharing

/// The store is swiped open and shared with two Family members, then one of
/// them adds an item and it shows up on your list straight away.
struct TutorialShareScene: View {
    let onDone: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @State private var cursor = DemoCursor()
    @State private var swipeOffset: CGFloat = 0
    @State private var isSheetOpen = false
    @State private var selected: Set<String> = []
    @State private var isShared = false
    @State private var itemCount = 3
    @State private var showsLiveUpdate = false

    private let storeName = "Whole Foods Market"
    private let family = ["Sam", "Mom"]

    var body: some View {
        DemoScreen(cursor: cursor, isDimmed: isSheetOpen) { _ in
            ZStack(alignment: .bottom) {
                storesScreen

                if showsLiveUpdate {
                    liveUpdate
                        .padding(.horizontal, 20)
                        .padding(.bottom, 24)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }

                if isSheetOpen {
                    demoDim
                        .transition(.opacity)
                    shareSheet
                        .transition(.move(edge: .bottom))
                }
            }
        }
        .task { await playDemo(onFirstPass: onDone, pass: play) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Demo: Whole Foods Market is swiped left and Share is tapped. Under Family, Sam and Mom are picked and the store is shared. When Sam adds Eggs, it appears on your list right away."
        )
    }

    // MARK: Script

    @MainActor
    private func play() async throws {
        swipeOffset = 0
        isSheetOpen = false
        selected = []
        isShared = false
        itemCount = 3
        showsLiveUpdate = false
        cursor.place(at: CGPoint(x: 170, y: 300))

        try await demoPause(0.5)
        cursor.show()
        try await demoPause(0.2)

        // Swipe the store to the left to reveal its actions.
        try await cursor.move(to: "storeRow", anchor: UnitPoint(x: 0.8, y: 0.5))
        cursor.press()
        try await demoPause(0.15)
        let dragTo = CGPoint(x: cursor.point.x - 140, y: cursor.point.y)
        withAnimation(DemoCursor.glide(0.6)) { swipeOffset = -140 }
        try await cursor.move(to: dragTo, duration: 0.6)
        cursor.release()
        try await demoPause(0.4)

        try await cursor.move(to: "swipe.share", duration: 0.5)
        try await cursor.click()
        withAnimation(.spring(response: 0.45, dampingFraction: 0.88)) {
            isSheetOpen = true
            swipeOffset = 0
        }
        try await demoPause(0.8)

        for name in family {
            try await cursor.move(to: "share.\(name)", anchor: UnitPoint(x: 0.92, y: 0.5), duration: 0.55)
            try await cursor.click()
            withAnimation(.spring(response: 0.3, dampingFraction: 0.7)) { _ = selected.insert(name) }
            try await demoPause(0.3)
        }
        try await demoPause(0.2)

        try await cursor.move(to: "share.send")
        try await cursor.click()
        withAnimation(.spring(response: 0.45, dampingFraction: 0.9)) {
            isSheetOpen = false
            isShared = true
        }
        try await cursor.move(to: CGPoint(x: 260, y: 230), duration: 0.6)
        cursor.hide()
        try await demoPause(0.6)

        // Sam adds something from their phone; it lands here as it happens.
        withAnimation(.spring(response: 0.5, dampingFraction: 0.8)) {
            showsLiveUpdate = true
            itemCount = 4
        }
        try await demoPause(2.8)

        withAnimation(.easeInOut(duration: 0.4)) {
            showsLiveUpdate = false
            isShared = false
            itemCount = 3
        }
        try await demoPause(0.7)
    }

    // MARK: Stores

    private var storesScreen: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Stores")
                .font(OrganicPalette.display(32))
                .foregroundColor(OrganicPalette.ink(colorScheme))
                .padding(.top, 22)

            ZStack(alignment: .trailing) {
                HStack(spacing: 8) {
                    swipeAction(icon: "square.and.arrow.up", fill: OrganicPalette.terracotta(colorScheme))
                        .demoTarget("swipe.share")
                    swipeAction(icon: "trash", fill: OrganicPalette.rust(colorScheme))
                }
                .opacity(swipeOffset < -20 ? 1 : 0)

                StoreItemView(store: Store(name: storeName, reminderCount: itemCount), isShared: isShared)
                    .background(OrganicCardBackground(colorScheme: colorScheme))
                    .offset(x: swipeOffset)
                    .demoTarget("storeRow")
            }

            StoreItemView(store: Store(name: "Trader Joe's", reminderCount: 2))
                .background(OrganicCardBackground(colorScheme: colorScheme))

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func swipeAction(icon: String, fill: Color) -> some View {
        Image(systemName: icon)
            .font(.system(size: 18, weight: .semibold))
            .foregroundColor(.white)
            .frame(width: 62, height: 72)
            .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(fill))
    }

    private var liveUpdate: some View {
        HStack(spacing: 10) {
            OrganicAvatar(name: "Sam", profilePictureURL: nil, size: 34)

            VStack(alignment: .leading, spacing: 1) {
                Text("Sam added Eggs")
                    .font(OrganicPalette.title(15))
                    .foregroundColor(OrganicPalette.ink(colorScheme))
                Text("\(storeName) · just now")
                    .font(OrganicPalette.body(12))
                    .foregroundColor(OrganicPalette.inkSoft(colorScheme))
                    .lineLimit(1)
            }

            Spacer(minLength: 0)

            Image(systemName: "dot.radiowaves.left.and.right")
                .font(.system(size: 14, weight: .semibold))
                .foregroundColor(OrganicPalette.sageInk(colorScheme))
                .symbolEffect(.variableColor.iterative)
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(OrganicPalette.surfaceRaised(colorScheme))
                .shadow(color: OrganicPalette.shadow(colorScheme), radius: 14, x: 0, y: 6)
        )
    }

    // MARK: Share Store sheet

    private var shareSheet: some View {
        VStack(spacing: 14) {
            ZStack {
                Text("Share Store")
                    .font(OrganicPalette.title(17))
                    .foregroundColor(OrganicPalette.ink(colorScheme))
                HStack {
                    Text("Cancel")
                        .font(.system(size: 17))
                        .foregroundColor(OrganicPalette.terracotta(colorScheme))
                    Spacer(minLength: 0)
                    Text("Share")
                        .font(OrganicPalette.title(16))
                        .foregroundColor(OrganicPalette.terracotta(colorScheme))
                        .opacity(selected.isEmpty ? 0.4 : 1)
                        .padding(.vertical, 6)
                        .demoTarget("share.send")
                }
            }
            .padding(.top, 18)

            HStack(spacing: 10) {
                tabChip(title: "Family", icon: "house.fill", isSelected: true)
                tabChip(title: "Friends", icon: "person.2.fill", isSelected: false)
            }

            HStack(spacing: 4) {
                permissionSegment(title: "Can Edit", icon: "pencil", isSelected: true)
                permissionSegment(title: "View Only", icon: "eye", isSelected: false)
            }
            .padding(4)
            .background(Capsule().fill(OrganicPalette.field(colorScheme)))

            VStack(spacing: 0) {
                recipientRow(
                    name: "All Family",
                    avatar: AnyView(
                        Image(systemName: "house.fill")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundColor(OrganicPalette.sageInk(colorScheme))
                            .frame(width: 42, height: 42)
                            .background(Circle().fill(OrganicPalette.sage(colorScheme)))
                    ),
                    isSelected: selected.count == family.count
                )
                ForEach(family, id: \.self) { name in
                    Rectangle()
                        .fill(OrganicPalette.divider(colorScheme))
                        .frame(height: 1)
                        .padding(.leading, 56)
                    recipientRow(
                        name: name,
                        avatar: AnyView(OrganicAvatar(name: name, profilePictureURL: nil, size: 42)),
                        isSelected: selected.contains(name)
                    )
                    .demoTarget("share.\(name)")
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 2)
            .background(OrganicCardBackground(colorScheme: colorScheme))

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 18)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(DemoSheetBackground())
        .padding(.top, 16)
    }

    private func tabChip(title: String, icon: String, isSelected: Bool) -> some View {
        HStack(spacing: 7) {
            Image(systemName: icon)
                .font(.system(size: 13, weight: .semibold))
            Text(title)
                .font(OrganicPalette.title(15))
        }
        .foregroundColor(isSelected ? OrganicPalette.sageInk(colorScheme) : OrganicPalette.inkSoft(colorScheme))
        .frame(maxWidth: .infinity)
        .padding(.vertical, 11)
        .background(
            Capsule().fill(isSelected ? OrganicPalette.sage(colorScheme) : OrganicPalette.field(colorScheme))
        )
    }

    private func permissionSegment(title: String, icon: String, isSelected: Bool) -> some View {
        HStack(spacing: 5) {
            Image(systemName: icon)
                .font(.system(size: 11, weight: .semibold))
            Text(title)
                .font(OrganicPalette.title(13))
        }
        .foregroundColor(isSelected ? OrganicPalette.onTerracotta(colorScheme) : OrganicPalette.inkSoft(colorScheme))
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(Capsule().fill(isSelected ? OrganicPalette.terracotta(colorScheme) : .clear))
    }

    private func recipientRow(name: String, avatar: AnyView, isSelected: Bool) -> some View {
        HStack(spacing: 14) {
            avatar

            Text(name)
                .font(OrganicPalette.body(17, weight: isSelected ? .semibold : .medium))
                .foregroundColor(isSelected ? OrganicPalette.terracotta(colorScheme) : OrganicPalette.ink(colorScheme))
                .lineLimit(1)

            Spacer(minLength: 0)

            Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                .font(.system(size: 22))
                .foregroundColor(isSelected ? OrganicPalette.terracotta(colorScheme) : OrganicPalette.outline(colorScheme))
                .contentTransition(.symbolEffect(.replace))
        }
        .padding(.vertical, 8)
    }
}

// MARK: - Previews

#Preview("Add store") {
    TutorialAddStoreScene(onDone: {})
        .frame(height: 380)
}

#Preview("Smart Category") {
    TutorialSmartSortScene(onDone: {})
        .frame(height: 380)
}

#Preview("Nearby") {
    TutorialNearbyScene(onDone: {})
        .frame(height: 380)
}

#Preview("Shortcuts") {
    TutorialShortcutsScene(onDone: {})
        .frame(height: 380)
}

#Preview("Sharing") {
    TutorialShareScene(onDone: {})
        .frame(height: 380)
}
