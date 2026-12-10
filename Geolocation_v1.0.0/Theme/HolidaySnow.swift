//
//  HolidaySnow.swift
//  Geolocation_v1.0.0
//
//  Holiday snowfall over the whole app, sheets included, plus the snow that
//  piles up on the Stores rows the flakes land on.
//
//  The flakes live in their own pass-through window stacked above the app's
//  window. SwiftUI presents sheets, covers and alerts inside the app's window,
//  so an overlay there would sit under every sheet — a window above it is the
//  only place snow stays on top of all of them. The window never takes a touch.
//

import SwiftUI
import UIKit
import Combine

// MARK: - Season

enum HolidaySeason {
    /// Snow, piles and the snowman show from December 1 through January 6,
    /// so a build shipped for the holidays quiets down by itself afterwards.
    static var isActive: Bool {
        let parts = Calendar.current.dateComponents([.month, .day], from: Date())
        guard let month = parts.month, let day = parts.day else { return false }
        return month == 12 || (month == 1 && day <= 6)
    }
}

// MARK: - Snow piles

/// One mound of snow on a row's top edge.
struct SnowBump: Identifiable, Equatable {
    let id = UUID()
    /// Horizontal center as a fraction of the row's width.
    var x: CGFloat
    /// Mound height above the row's top edge, in points.
    var height: CGFloat
    /// Mound width, in points.
    var width: CGFloat
}

/// The snow that has landed on one row. Each row observes only its own pile,
/// so a flake landing on one store doesn't redraw the others.
@MainActor
final class SnowPile: ObservableObject {
    @Published private(set) var bumps: [SnowBump] = []

    private static let maxBumps = 3
    private static let maxHeight: CGFloat = 9
    private static let maxWidth: CGFloat = 54

    /// Adds a flake that landed at `fraction` across a row `rowWidth` wide.
    /// It joins a mound it falls on, otherwise starts a new one — until the
    /// row has its share of mounds, after which the nearest one grows.
    func land(at fraction: CGFloat, rowWidth: CGFloat) {
        let nearest = bumps.indices.min { abs(bumps[$0].x - fraction) < abs(bumps[$1].x - fraction) }
        let touches = nearest.map { abs(bumps[$0].x - fraction) * rowWidth < bumps[$0].width * 0.6 } ?? false

        withAnimation(.spring(response: 0.5, dampingFraction: 0.7)) {
            if let nearest, touches || bumps.count >= Self.maxBumps {
                // Snow already on the row settles toward where it is landing.
                var bump = bumps[nearest]
                bump.height = min(bump.height + 0.9, Self.maxHeight)
                bump.width = min(bump.width + 3, Self.maxWidth)
                bump.x += (fraction - bump.x) * 0.08
                bumps[nearest] = bump
            } else {
                bumps.append(SnowBump(x: fraction, height: 3.4, width: 20))
            }
        }
    }
}

// MARK: - Engine

/// Runs the flakes and knows where the Stores rows are, so a flake crossing a
/// row's top edge can land on it.
@MainActor
final class SnowfallEngine {
    static let shared = SnowfallEngine()

    /// A row's frame in window coordinates, and the pile it feeds.
    private struct Target {
        var frame: CGRect
        let pile: SnowPile
    }

    private var targets: [String: Target] = [:]
    private var piles: [String: SnowPile] = [:]

    /// The app's own window. Rows only catch snow while nothing is presented
    /// over it — a row under a sheet can't be seen collecting any.
    weak var appWindow: UIWindow?

    /// The pile for a store, kept for the session so a row scrolled away and
    /// back still has its snow.
    func pile(for id: String) -> SnowPile {
        if let pile = piles[id] { return pile }
        let pile = SnowPile()
        piles[id] = pile
        return pile
    }

    func updateTarget(id: String, frame: CGRect) {
        targets[id] = Target(frame: frame, pile: pile(for: id))
    }

    func removeTarget(id: String) {
        targets[id] = nil
    }

    /// Whether a flake falling from `oldY` to `newY` at `x` lands on a row,
    /// returning true if it did (the flake is then used up).
    func catchFlake(x: CGFloat, from oldY: CGFloat, to newY: CGFloat) -> Bool {
        guard !targets.isEmpty, isAppWindowUncovered else { return false }
        for target in targets.values {
            let edge = target.frame.minY
            // Stay clear of the rounded corners, where snow would hang in air.
            let inset: CGFloat = 18
            guard oldY < edge, newY >= edge,
                  x > target.frame.minX + inset, x < target.frame.maxX - inset
            else { continue }
            // Most flakes drift past, so rows further down still get some.
            guard CGFloat.random(in: 0...1) < 0.3 else { return false }
            let width = target.frame.width
            target.pile.land(at: (x - target.frame.minX) / width, rowWidth: width)
            return true
        }
        return false
    }

    private var isAppWindowUncovered: Bool {
        appWindow?.rootViewController?.presentedViewController == nil
    }

    /// Light or dark as the app is showing it right now — including a screen
    /// or sheet that pins its own scheme with `preferredColorScheme`, which
    /// only reaches the app's window and would otherwise leave the snow in
    /// the wrong colors.
    var appInterfaceStyle: UIUserInterfaceStyle? {
        var controller = appWindow?.rootViewController
        while let presented = controller?.presentedViewController, !presented.isBeingDismissed {
            controller = presented
        }
        return controller?.view.window == nil ? nil : controller?.traitCollection.userInterfaceStyle
    }
}

// MARK: - Overlay window

/// The window the flakes fall in. Above the app's window, below the
/// keyboard and system alerts, and never hit-testable.
final class SnowfallWindow: UIWindow {
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? { nil }
}

/// Root controller of the snow window. It leaves the status bar to the app:
/// the topmost window's controller otherwise gets a say in its style.
private final class SnowfallViewController: UIViewController {
    weak var appWindow: UIWindow?

    private var appController: UIViewController? {
        var controller = appWindow?.rootViewController
        while let presented = controller?.presentedViewController { controller = presented }
        return controller
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        appController?.preferredStatusBarStyle ?? .default
    }

    override var prefersStatusBarHidden: Bool {
        appController?.prefersStatusBarHidden ?? false
    }

    override func loadView() {
        let view = SnowfallView()
        view.isUserInteractionEnabled = false
        view.accessibilityElementsHidden = true
        self.view = view
    }
}

/// Installs the snow window over whatever window this lands in. Attach once,
/// at the root of the app.
struct SnowfallInstaller: UIViewRepresentable {
    func makeUIView(context: Context) -> InstallerView { InstallerView() }
    func updateUIView(_ uiView: InstallerView, context: Context) {}

    final class InstallerView: UIView {
        private var snowWindow: SnowfallWindow?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard HolidaySeason.isActive,
                  snowWindow == nil,
                  let window,
                  let scene = window.windowScene,
                  !(window is SnowfallWindow)
            else { return }

            SnowfallEngine.shared.appWindow = window

            let snow = SnowfallWindow(windowScene: scene)
            snow.windowLevel = UIWindow.Level(rawValue: UIWindow.Level.normal.rawValue + 1)
            snow.backgroundColor = .clear
            snow.isUserInteractionEnabled = false
            let controller = SnowfallViewController()
            controller.appWindow = window
            snow.rootViewController = controller
            // Visible but never key: the app's window keeps the keyboard focus.
            snow.isHidden = false
            snowWindow = snow
        }
    }
}

// MARK: - Flakes

/// Draws and moves the flakes. Each flake is its own small layer, so a frame
/// is a handful of position changes the GPU composites — nothing is redrawn.
final class SnowfallView: UIView {
    private struct Flake {
        let layer: CALayer
        var x: CGFloat
        var y: CGFloat
        var radius: CGFloat
        var speed: CGFloat        // points per second
        var swayPhase: CGFloat
        var swaySpeed: CGFloat
        var swayAmount: CGFloat
        var depth: CGFloat        // 0 far … 1 near
    }

    private var flakes: [Flake] = []
    private var displayLink: CADisplayLink?
    private var lastTimestamp: CFTimeInterval?
    private var frameCount = 0

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        clipsToBounds = true
        NotificationCenter.default.addObserver(
            self, selector: #selector(reduceMotionChanged),
            name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil
        )
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: SnowfallView, _: UITraitCollection) in
            view.applyColors()
        }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        updateRunning()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if flakes.isEmpty, bounds.width > 0 { makeFlakes() }
    }

    @objc private func reduceMotionChanged() { updateRunning() }

    /// With Reduce Motion on there is no snow at all: a screen full of
    /// drifting dots is exactly the motion that setting asks to remove.
    private func updateRunning() {
        let shouldRun = window != nil && !UIAccessibility.isReduceMotionEnabled
        isHidden = !shouldRun
        if shouldRun, displayLink == nil {
            let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
            link.preferredFrameRateRange = CAFrameRateRange(minimum: 30, maximum: 60, preferred: 60)
            link.add(to: .main, forMode: .common)
            displayLink = link
            lastTimestamp = nil
        } else if !shouldRun {
            displayLink?.invalidate()
            displayLink = nil
        }
    }

    private func makeFlakes() {
        // About one flake per 8pt of width: a light flurry, not a blizzard.
        let count = Int(bounds.width / 8)
        flakes = (0..<count).map { _ in
            let layer = CALayer()
            layer.actions = ["position": NSNull(), "bounds": NSNull(), "opacity": NSNull()]
            self.layer.addSublayer(layer)
            var flake = Flake(layer: layer, x: 0, y: 0, radius: 0, speed: 0,
                              swayPhase: 0, swaySpeed: 0, swayAmount: 0, depth: 0)
            respawn(&flake, anywhere: true)
            return flake
        }
        applyColors()
    }

    private func respawn(_ flake: inout Flake, anywhere: Bool) {
        let depth = CGFloat.random(in: 0...1)
        flake.depth = depth
        flake.radius = 1.2 + depth * 2.6
        flake.speed = 28 + depth * 46 + CGFloat.random(in: -6...6)
        flake.swayPhase = .random(in: 0...(2 * .pi))
        flake.swaySpeed = .random(in: 0.6...1.4)
        flake.swayAmount = 6 + depth * 14
        flake.x = .random(in: 0...max(bounds.width, 1))
        flake.y = anywhere ? .random(in: -20...bounds.height) : -10
        let size = flake.radius * 2
        flake.layer.bounds = CGRect(x: 0, y: 0, width: size, height: size)
        flake.layer.cornerRadius = flake.radius
        // A set path keeps the halo cheap: no offscreen pass to find the shape.
        flake.layer.shadowPath = UIBezierPath(ovalIn: flake.layer.bounds).cgPath
        flake.layer.opacity = Float(0.55 + depth * 0.4)
    }

    /// White flakes in both modes. Light mode sits them on the holiday
    /// blue-grey canvas, and gives each a soft cool halo so a flake still
    /// shows while it crosses a white card. Dark mode needs no halo; its
    /// flakes are dimmed a touch so they glow rather than glare.
    private func applyColors() {
        let dark = traitCollection.userInterfaceStyle == .dark
        let fill = dark ? UIColor(white: 0.97, alpha: 0.9) : UIColor.white
        for flake in flakes {
            flake.layer.backgroundColor = fill.cgColor
            flake.layer.shadowColor = UIColor(red: 0.30, green: 0.42, blue: 0.56, alpha: 1).cgColor
            flake.layer.shadowOpacity = dark ? 0 : 0.55
            flake.layer.shadowRadius = 1.2
            flake.layer.shadowOffset = .zero
        }
    }

    @objc private func tick(_ link: CADisplayLink) {
        let dt = min(CGFloat(link.targetTimestamp - (lastTimestamp ?? link.timestamp)), 1.0 / 20)
        lastTimestamp = link.targetTimestamp
        guard dt > 0 else { return }

        let engine = SnowfallEngine.shared
        let height = bounds.height

        // Follow the app's light/dark a few times a second; a change here
        // re-colors the flakes through the trait-change registration.
        frameCount &+= 1
        if frameCount % 10 == 0, let window, let style = engine.appInterfaceStyle,
           window.overrideUserInterfaceStyle != style {
            window.overrideUserInterfaceStyle = style
        }
        for index in flakes.indices {
            var flake = flakes[index]
            let oldY = flake.y
            flake.y += flake.speed * dt
            flake.swayPhase += flake.swaySpeed * dt
            let x = flake.x + sin(flake.swayPhase) * flake.swayAmount

            // Only the nearer, bigger flakes settle on rows; the far ones
            // read as background and fall past.
            if flake.depth > 0.35, engine.catchFlake(x: x, from: oldY, to: flake.y) {
                respawn(&flake, anywhere: false)
            } else if flake.y > height + 10 {
                respawn(&flake, anywhere: false)
            } else {
                flake.layer.position = CGPoint(x: x, y: flake.y)
            }
            flakes[index] = flake
        }
    }

    deinit {
        displayLink?.invalidate()
    }
}

// MARK: - Row snow

extension View {
    /// Lets snow from the holiday overlay land and pile up on this view's
    /// top edge. `id` keeps each row's pile its own across scrolling.
    func catchesSnow(id: String) -> some View {
        modifier(SnowCatcher(id: id))
    }
}

private struct SnowCatcher: ViewModifier {
    let id: String

    func body(content: Content) -> some View {
        if HolidaySeason.isActive {
            content
                .overlay(alignment: .top) {
                    SnowCapView(pile: SnowfallEngine.shared.pile(for: id))
                }
                .onGeometryChange(for: CGRect.self) { proxy in
                    proxy.frame(in: .global)
                } action: { frame in
                    SnowfallEngine.shared.updateTarget(id: id, frame: frame)
                }
                .onDisappear {
                    SnowfallEngine.shared.removeTarget(id: id)
                }
        } else {
            content
        }
    }
}

/// The mounds sitting on a row's top edge, with a thin drape of snow just
/// over the edge so they look settled on it rather than floating above it.
private struct SnowCapView: View {
    @ObservedObject var pile: SnowPile
    @Environment(\.colorScheme) private var colorScheme

    /// How far the drape hangs over the edge, into the card.
    private let drape: CGFloat = 2.5
    private let headroom: CGFloat = 10

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            SnowCapShape(bumps: pile.bumps, rowWidth: width, baseline: headroom)
                .fill(snowFill)
                .overlay(
                    SnowCapShape(bumps: pile.bumps, rowWidth: width, baseline: headroom)
                        .stroke(rimColor, lineWidth: 0.5)
                )
                .shadow(color: shadowColor, radius: 1.5, y: 1)
        }
        .frame(height: headroom + drape)
        .offset(y: -headroom)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    /// White on top fading to a cool shade underneath, so the mound has a
    /// little volume. Dark mode keeps it a shade under pure white so it
    /// doesn't glare off the dark cards.
    private var snowFill: LinearGradient {
        let top = colorScheme == .dark ? Color(white: 0.93) : .white
        let bottom = colorScheme == .dark
            ? Color(red: 0.76, green: 0.83, blue: 0.90)
            : Color(red: 0.93, green: 0.96, blue: 0.99)
        return LinearGradient(colors: [top, bottom], startPoint: .top, endPoint: .bottom)
    }

    /// Light mode needs an edge to separate white snow from a white card.
    private var rimColor: Color {
        colorScheme == .dark
            ? Color.white.opacity(0.25)
            : Color(red: 0.55, green: 0.65, blue: 0.76).opacity(0.5)
    }

    private var shadowColor: Color {
        colorScheme == .dark ? .black.opacity(0.35) : Color(red: 0.3, green: 0.42, blue: 0.56).opacity(0.3)
    }
}

/// The snow line along a row's top: every mound is a smooth bell, and where
/// mounds overlap the taller one wins, so neighbouring mounds merge into one
/// drift with a single outline. Underneath, a shallow lip hangs over the edge.
private struct SnowCapShape: Shape {
    var bumps: [SnowBump]
    let rowWidth: CGFloat
    let baseline: CGFloat

    func path(in rect: CGRect) -> Path {
        var path = Path()
        guard !bumps.isEmpty, rowWidth > 0 else { return path }
        let drape = rect.height - baseline
        let step: CGFloat = 1.5

        func height(at x: CGFloat) -> CGFloat {
            bumps.reduce(0) { tallest, bump in
                let t = (x - bump.x * rowWidth) / (bump.width / 2)
                guard abs(t) < 1 else { return tallest }
                return max(tallest, bump.height * (cos(.pi * t) + 1) / 2)
            }
        }

        // Walk the width and close off each continuous run of snow.
        var run: [(x: CGFloat, h: CGFloat)] = []
        func closeRun() {
            defer { run.removeAll() }
            guard let first = run.first, let last = run.last, run.count > 1 else { return }
            path.move(to: CGPoint(x: first.x, y: baseline))
            for point in run { path.addLine(to: CGPoint(x: point.x, y: baseline - point.h)) }
            path.addLine(to: CGPoint(x: last.x, y: baseline))
            for point in run.reversed() {
                path.addLine(to: CGPoint(x: point.x, y: baseline + min(point.h * 0.25, drape)))
            }
            path.closeSubpath()
        }

        var x: CGFloat = 0
        while x <= rowWidth {
            let h = height(at: x)
            if h > 0.15 { run.append((x, h)) } else { closeRun() }
            x += step
        }
        closeRun()
        return path
    }
}
