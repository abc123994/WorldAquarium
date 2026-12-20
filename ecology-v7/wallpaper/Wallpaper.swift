import AppKit
import MetalKit
import CoreImage
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import simd

private struct Scene {
    var clock, pulse, eye, right, up, forward, viewport, ecology: V4
}
private struct Mesh: Decodable {
    let bank, fish, vertices, variants: Int
    let species: [String]
    let angle: Float
    let eye: [Float]
}

private func issue(_ message: String) -> NSError {
    NSError(domain: "WorldAquariumWallpaper", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

private final class RiverAssets {
    let mesh: Mesh
    let device: MTLDevice
    let pipeline: MTLRenderPipelineState
    let farDepth, nearDepth: MTLDepthStencilState
    let vertices, indices: MTLBuffer
    let clearance: Clearance
    let plantTriangles, riverTriangles: Int

    init(_ resources: URL) throws {
        guard let gpu = MTLCreateSystemDefaultDevice() else { throw issue("Metal device unavailable") }
        device = gpu
        clearance = try Clearance(resources.appendingPathComponent("river.clearance"))
        mesh = try JSONDecoder().decode(Mesh.self, from: Data(contentsOf: resources.appendingPathComponent("river.json")))
        let vtx = try Data(contentsOf: resources.appendingPathComponent("river.vtx"))
        let idx = try Data(contentsOf: resources.appendingPathComponent("river.idx"))
        guard mesh.eye.count == 3, mesh.bank > 0, mesh.fish > 0, mesh.vertices > 0,
              vtx.count == mesh.vertices * 40, mesh.variants == 11, mesh.species == ["PN","CM","TA","CH","SF","RM","MA","MF","AO","HM","OB"], idx.count == (mesh.bank + mesh.fish * mesh.variants) * 4,
              let vb = vtx.withUnsafeBytes({ gpu.makeBuffer(bytes: $0.baseAddress!, length: $0.count) }),
              let ib = idx.withUnsafeBytes({ gpu.makeBuffer(bytes: $0.baseAddress!, length: $0.count) })
        else { throw issue("Invalid river mesh buffers") }
        // Count triangles by the actual indexed bank mesh and River.metal group.
        let index = ib.contents().assumingMemoryBound(to: UInt32.self)
        let vertex = vb.contents().assumingMemoryBound(to: Float.self)
        guard mesh.bank % 3 == 0, mesh.fish % 3 == 0 else { throw issue("Incomplete triangles") }
        for i in 0..<(idx.count/4) where Int(index[i]) >= mesh.vertices { throw issue("Invalid mesh index") }
        var plants = 0, river = 0
        for i in stride(from: 0, to: mesh.bank, by: 3) {
            let id = Int(index[i])
            guard id < mesh.vertices else { throw issue("Invalid river index") }
            switch vertex[id * 10 + 9] {
            case 1, 6: plants += 1
            case 0, 5: river += 1
            default: break
            }
        }
        plantTriangles = plants
        riverTriangles = river
        vertices = vb
        indices = ib
        let lib = try gpu.makeLibrary(URL: resources.appendingPathComponent("River.metallib"))
        let desc = MTLRenderPipelineDescriptor()
        desc.vertexFunction = lib.makeFunction(name: "river")
        desc.fragmentFunction = lib.makeFunction(name: "water")
        desc.colorAttachments[0].pixelFormat = .bgra8Unorm_srgb
        desc.depthAttachmentPixelFormat = .depth32Float
        pipeline = try gpu.makeRenderPipelineState(descriptor: desc)
        let depth = MTLDepthStencilDescriptor()
        guard let back = gpu.makeDepthStencilState(descriptor: depth) else { throw issue("Depth state unavailable") }
        farDepth = back
        depth.depthCompareFunction = .less
        depth.isDepthWriteEnabled = true
        guard let front = gpu.makeDepthStencilState(descriptor: depth) else { throw issue("Depth state unavailable") }
        nearDepth = front
    }
}

private final class RiverView: MTKView {
    var click: ((SIMD2<Float>) -> Void)?
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) {
        let p = convert(event.locationInWindow, from: nil)
        guard bounds.width > 0, bounds.height > 0 else { return }
        click?(SIMD2(Float(p.x / bounds.width * 2 - 1), Float(p.y / bounds.height * 2 - 1)))
    }
    override func layout() {
        super.layout()
        resizeDrawable()
    }
    override func viewDidChangeBackingProperties() {
        super.viewDidChangeBackingProperties()
        resizeDrawable()
    }
    func resizeDrawable() {
        let px = convertToBacking(bounds).size
        guard px.width > 0, px.height > 0 else { return }
        let scale = min(1, 1920 / px.width, 1080 / px.height)
        drawableSize = CGSize(width: max(1, floor(px.width * scale)),
                              height: max(1, floor(px.height * scale)))
    }
}

private final class RiverRenderer: NSObject, MTKViewDelegate {
    let assets: RiverAssets
    let queue: MTLCommandQueue
    let swimming: Swimming
    var snapshot: Snapshot? {
        didSet {
            guard let id = followed, let snapshot else { return }
            if let death = snapshot.confirmedDeath(id) {
                deathReturns += 1
                lastDeath = death
                returning = true
                select(nil)
            } else if let actor = snapshot.actor(id) {
                tracked = actor
            }
            // Missing data or an unconfirmed offline forecast is not a death.
        }
    }
    private(set) var tracked: Fish?
    private(set) var lastDeath: Death?
    private(set) var fixedX: Float?
    private(set) var cameraMix: Float = 0
    private(set) var targetPosition: [Float] = []
    private(set) var eyePosition: [Float] = []
    private var lastMovieFrame: Float = -1
    var recordLifecycle = false
    private(set) var followed: String?
    private var returning = false
    private(set) var deathReturns = 0
    private var mix: Float = 0
    private var lastTarget = V3.zero
    private var lastDir = V3(0, 1, 0)
    private var lastTick = ProcessInfo.processInfo.systemUptime
    private let started = ProcessInfo.processInfo.systemUptime
    private var flood: Float = 0
    private var night: Float = 0
    var player: HuntPlayer!
    var recordHunt = false
    var visual: VisualEvents!
    var recordVisual = false
    private lazy var overlayContext = CIContext(mtlDevice: assets.device)
    private var marker: (id:String, image:CIImage)?
    let caption = NSTextField(labelWithString:"")
    var recordSwimming = false
    private var effect: (point: SIMD2<Float>, start: Double)?
    private var hits: [(String, SIMD2<Float>)] = []
    private var aspect: Float = 1
    private let inFlight = DispatchSemaphore(value: 2)
    private(set) var presented = 0
    private(set) var drawCounts = [String:Int]()
    var captureDirectory: URL?
    private var captures = 0
    private var phases = Set<String>()
    private(set) var gpuError: String?
    var mode: String { followed != nil ? "select_pov" : returning && mix > 0 ? "death_return" : "idle_full" }

    init(_ assets: RiverAssets, swimming: Swimming) throws {
        self.assets = assets
        self.swimming = swimming
        guard let queue = assets.device.makeCommandQueue() else { throw issue("Metal queue unavailable") }
        self.queue = queue
    }

    func select(_ id: String?) {
        if id != nil { returning = false }
        followed = id
        tracked = id.flatMap { snapshot?.actor($0) }
    }

    func ripple(_ p: SIMD2<Float>) {
        effect = (p, ProcessInfo.processInfo.systemUptime)
    }

    func fish(at point: SIMD2<Float>) -> String? {
        let metric = SIMD2<Float>(1, 1/aspect)
        func distance(_ p: SIMD2<Float>) -> Float { simd_distance(p * metric, point * metric) }
        guard let hit = hits.min(by: { distance($0.1) < distance($1.1) }),
              distance(hit.1) < 0.10 else { return nil }
        return hit.0
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}
    func draw(in view: MTKView) {
        guard inFlight.wait(timeout: .now()) == .success else { return }
        var committed = false
        defer { if !committed { inFlight.signal() } }
        guard let pass = view.currentRenderPassDescriptor,
              let drawable = view.currentDrawable, let cmd = queue.makeCommandBuffer(),
              let encoder = cmd.makeRenderCommandEncoder(descriptor: pass) else { return }
        let now = ProcessInfo.processInfo.systemUptime
        let t = Float(now - started)
        let dt = min(0.10, Float(now - lastTick))
        lastTick = now
        let step = min(1, dt * 1.7)
        flood += ((snapshot?.water ?? 0) - flood) * step
        let lightTarget = snapshot?.darkness ?? (snapshot?.night == true ? 1 : 0)
        night += (lightTarget - night) * step
        let ready = (snapshot?.fish ?? []).compactMap { f in swimming.pose(f).map { (f,$0) } }
        let fish = ready.map { $0.0 }
        let poses = ready.map { $0.1 }
        let target = fish.firstIndex { $0.id == followed && $0.member == 0 }
        if let actor = tracked, let pose = swimming.pose(actor) {
            // Off-budget actors use the same continuously updated simulation.
            targetPosition = [pose.center.x,pose.center.y,pose.center.z]
            let e = assets.mesh.eye
            let z = (pose.center.y-e[1])*0.98712 - (pose.center.z-e[2])*0.16
            fixedX = (pose.center.x-e[0]) / (max(0.001,z)*tan(assets.mesh.angle*0.5))
            let heading = V3(pose.direction.x,pose.direction.y,pose.direction.z)
            lastDir = simd_normalize(heading-V3(0,0,0.09))
            let look = pose.center+heading*pose.xyzSize.w*0.53+V3(0,0,0.09)
            lastTarget = assets.clearance.distance(look) > 0.16 ? look : pose.center
        }
        else { fixedX = nil; targetPosition = [] }
        mix += (tracked == nil ? -1 : 1) * dt * 1.42
        mix = max(0, min(1, mix))
        if mix == 0 { returning = false }
        let eased = mix * mix * (3 - 2 * mix)
        let eyeArray = assets.mesh.eye
        let eye = V3(eyeArray[0],eyeArray[1],eyeArray[2]) * (1-eased) + lastTarget * eased
        cameraMix = eased
        eyePosition = [eye.x,eye.y,eye.z]
        let forward = simd_normalize(V3(0,0.98712,-0.16) * (1-eased) + lastDir * eased)
        let right = simd_normalize(simd_cross(forward, V3(0,0,1)))
        let up = simd_cross(right,forward)
        aspect = Float(drawable.texture.width) / Float(drawable.texture.height)
        var pulse = V4.zero
        if let fx = effect {
            let age = Float(now - fx.start)
            if age < 1.6 {
                pulse = V4(fx.point.x, fx.point.y, age, (1-age/1.6)*0.76)
            } else { effect = nil }
        }
        let fov = tan(assets.mesh.angle * 0.5) * (1-eased) + 0.77 * eased
        var scene = Scene(clock: V4(swimming.shaderClock ?? t,aspect,0.49*flood,night),
                          pulse: pulse, eye: V4(eye,fov), right: V4(right,0),
                          up: V4(up,0), forward: V4(forward,0),
                          viewport: V4(2/Float(drawable.texture.width),2/Float(drawable.texture.height),0,0),
                          ecology: V4(snapshot?.food ?? 0,snapshot?.film ?? 0,
                                      snapshot?.litter ?? 0,snapshot?.sediment ?? 0))
        let hunt=player.frame
        let feeding = hunt == nil && visual.frame?.event.kind == "feeding" ? visual.frame : nil
        if hunt != nil || feeding != nil {
            // Historical actors share the close-up camera, clear of the bank.
            let focus=V3(0,-10,3.80)
            scene.eye = V4(focus,max(0.78,aspect*0.27))
            scene.forward=V4(0,1,0,0);scene.right=V4(1,0,0,0);scene.up=V4(0,0,1,0)
            eyePosition = [focus.x,focus.y,focus.z]
            scene.clock.w=min(0.46,night)
            if let h = hunt {
                scene.clock.x=h.elapsed
                scene.pulse=V4(h.elapsed, h.intake, 0, 2)
            } else if let feeding {
                scene.clock.x = Float(feeding.elapsed)
                scene.pulse = V4(0,0,0,3)
            }
        }
        hits = []
        for (i, pose) in poses.enumerated() {
            guard hunt == nil, feeding == nil, fish[i].member == 0 else { continue }
            let r = pose.center - eye
            let z = simd_dot(r,forward)
            if z > 1 {
                hits.append((fish[i].id, SIMD2(simd_dot(r,right),simd_dot(r,up)*aspect)/(z*fov)))
            }
        }

        encoder.setRenderPipelineState(assets.pipeline)
        encoder.setVertexBuffer(assets.vertices, offset: 0, index: 0)
        encoder.setFragmentBytes(&scene, length: MemoryLayout<Scene>.stride, index: 1)
        var background = scene
        background.pulse.z = -1
        encoder.setVertexBytes(&background, length: MemoryLayout<Scene>.stride, index: 1)
        encoder.setDepthStencilState(assets.farDepth)
        // Water and light shafts share the full-screen water fragment pass.
        let backgroundVertices = 3
        encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: backgroundVertices)
        var counts = ["water": backgroundVertices/3, "light": backgroundVertices/3, "fish": 0]
        encoder.setVertexBytes(&scene, length: MemoryLayout<Scene>.stride, index: 1)
        encoder.setDepthStencilState(assets.nearDepth)
        encoder.drawIndexedPrimitives(type: .triangle, indexCount: assets.mesh.bank, indexType: .uint32,
                                      indexBuffer: assets.indices, indexBufferOffset: 0)
        counts["plants"] = assets.plantTriangles
        counts["river"] = assets.riverTriangles
        for kind in 0..<assets.mesh.variants {
            var batch = poses.indices.compactMap { i -> Pose? in
                guard fish[i].visualKind == kind, !(i == target && eased > 0.7) else { return nil }
                return poses[i]
            }
            if let h=hunt {
                batch.removeAll(keepingCapacity:true)
                let code=assets.mesh.species[kind]
                if code==h.event.pred_species {batch.append(h.predator)}
                if code==h.event.prey_species && h.visible {batch.append(h.prey)}
                scene.viewport.z = code==h.event.pred_species ? 1+h.bite : -1
                scene.viewport.w = h.intake
                encoder.setVertexBytes(&scene,length:MemoryLayout<Scene>.stride,index:1)
                encoder.setFragmentBytes(&scene,length:MemoryLayout<Scene>.stride,index:1)
            } else if let feeding {
                guard assets.mesh.species[kind] == feeding.event.species else { continue }
                batch = [Pose(xyzSize: V4(-0.65,-6.6,3.8,1.6), direction: V4(1,0,0,0))]
            }
            guard !batch.isEmpty else { continue }
            batch.withUnsafeBytes {
                encoder.setVertexBytes($0.baseAddress!, length: $0.count, index: 2)
            }
            let offset = (assets.mesh.bank + kind*assets.mesh.fish)*4
            encoder.drawIndexedPrimitives(type: .triangle, indexCount: assets.mesh.fish, indexType: .uint32,
                                          indexBuffer: assets.indices, indexBufferOffset: offset,
                                          instanceCount: batch.count)
            counts["fish", default: 0] += batch.count * (assets.mesh.fish/3)
        }
        encoder.endEncoding()
        if hunt == nil, let frame = visual.frame, frame.event.kind == "natural_death" {
            drawMarker(frame, texture:drawable.texture, command:cmd)
        }
        let capture = stageCapture(drawable.texture, command: cmd, time: t)
        let captureReady = DispatchGroup()
        if capture != nil { captureReady.enter() }
        cmd.addCompletedHandler { [weak self, inFlight] result in
            inFlight.signal()
            if capture != nil { captureReady.leave() }
            if let e = result.error {
                DispatchQueue.main.async { self?.gpuError = e.localizedDescription }
            }
        }
        drawable.addPresentedHandler { [weak self, counts] _ in
            DispatchQueue.main.async {
                self?.presented += 1
                self?.drawCounts = counts
            }
            if let capture { captureReady.notify(queue: .global(qos: .utility), execute: capture) }
        }
        cmd.present(drawable)
        cmd.commit()
        committed = true
    }

    // Composite onto the actual drawable before the optional QA blit.
    private func drawMarker(_ frame: VisualFrame, texture: MTLTexture, command: MTLCommandBuffer) {
        let e = frame.event
        if marker?.id != e.event_id {
            let title = "死亡紀錄 · \(e.species) · \(e.actor_id) · \(e.cause ?? "")" as NSString
            let style: [NSAttributedString.Key:Any] = [
                .font:NSFont.monospacedSystemFont(ofSize:24,weight:.medium), .foregroundColor:NSColor.white
            ]
            let size = NSSize(width:ceil(title.size(withAttributes:style).width)+48,height:60)
            let image = NSImage(size:size, flipped:false) { rect in
                NSColor.black.withAlphaComponent(0.72).setFill()
                NSBezierPath(roundedRect:rect,xRadius:12,yRadius:12).fill()
                title.draw(at:NSPoint(x:24,y:15),withAttributes:style)
                return true
            }
            guard let cg = image.cgImage(forProposedRect:nil,context:nil,hints:nil) else { return }
            marker = (e.event_id, CIImage(cgImage:cg))
        }
        guard let label = marker?.image else { return }
        let scale = min(1, CGFloat(texture.width)*0.9/label.extent.width)
        let faded = label.transformed(by:CGAffineTransform(scaleX:scale,y:scale))
            .applyingFilter("CIColorMatrix",parameters:["inputAVector":CIVector(x:0,y:0,z:0,w:frame.opacity)])
        let dst = CIRenderDestination(mtlTexture:texture,commandBuffer:command)
        dst.isFlipped = true
        dst.blendKernel = .sourceOver
        let at = CGPoint(x:round((CGFloat(texture.width)-faded.extent.width)/2),y:CGFloat(texture.height)*0.1)
        do { _ = try overlayContext.startTask(toRender:faded, from:faded.extent, to:dst, at:at) }
        catch { gpuError = error.localizedDescription }
    }

    // Opt-in QA only: write after WindowServer presentation.
    private func stageCapture(_ texture: MTLTexture, command: MTLCommandBuffer, time: Float) -> (() -> Void)? {
        guard let dir = captureDirectory, let scene = snapshot else { return nil }
        let movie = (recordVisual && visual.frame != nil) || (recordHunt && player.frame != nil) || (recordLifecycle && time >= 6 && time < 85)
            || (recordSwimming && ((4...15).contains(time) || (17...36).contains(time)))
        let phase = mode == "select_pov" && cameraMix > 0.99 ? "pov" :
            mode == "death_return" && cameraMix < 0.8 ? "return" :
            mode == "idle_full" && deathReturns > 0 ? "full" : ""
        let extra = !movie && !phase.isEmpty && !phases.contains(phase)
        if movie {
            guard time - lastMovieFrame >= 0.071 else { return nil }
            lastMovieFrame = time
        } else if !extra {
            guard (captures < 2), time > (captures == 0 ? 2 : 5) else { return nil }
        }
        let width = texture.width, height = texture.height
        let stride = (width * 4 + 255) & ~255
        guard let buf = assets.device.makeBuffer(length: stride*height, options: .storageModeShared),
              let blit = command.makeBlitCommandEncoder() else { return nil }
        blit.copy(from: texture, sourceSlice: 0, sourceLevel: 0, sourceOrigin: MTLOrigin(),
                  sourceSize: MTLSize(width: width, height: height, depth: 1), to: buf,
                  destinationOffset: 0, destinationBytesPerRow: stride, destinationBytesPerImage: stride*height)
        blit.endEncoding()
        if extra { phases.insert(phase) } else if !movie { captures += 1 }
        let base = String(format:"frame-%08d",Int(time*1000))
        let url = dir.appendingPathComponent(movie ? base+".jpg" : extra ? phase+".png" : "wallpaper-\(captures).png")
        let metadata: [String:Any] = [
            "visual":visual.status,"marker_opacity":visual.frame?.opacity ?? 0,
            "hunt":player.status,"digest":scene.digest,"minute":scene.minute ?? -1,"visualKind":tracked?.visualKind ?? -1,
            "t":time,"day":scene.day,"mode":mode,"mix":cameraMix,"id":followed ?? "",
            "zone":tracked.map { $0.deep ? "deep" : "window" } ?? "",
            "age":tracked?.age ?? -1,"species":tracked?.species ?? "",
            "fixed_x":fixedX as Any? ?? NSNull(),"position":targetPosition,"eye":eyePosition,
            "represented":scene.fish.contains { $0.id == followed },
            "death_cause":lastDeath?.cause ?? "", "death_day":lastDeath?.day ?? -1
        ]
        let eventData = try? JSONSerialization.data(withJSONObject:metadata)
        return {
            DispatchQueue.global(qos: .utility).async {
                let data = Data(bytes: buf.contents(), count: stride * height)
                guard let provider = CGDataProvider(data: data as CFData),
                      let space = CGColorSpace(name: CGColorSpace.sRGB),
                      let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32,
                                          bytesPerRow: stride, space: space,
                                          bitmapInfo: [.byteOrder32Little, CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipFirst.rawValue)],
                                          provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent),
                      let dst = CGImageDestinationCreateWithURL(url as CFURL, (movie ? UTType.jpeg : UTType.png).identifier as CFString, 1, nil)
                else { return }
                CGImageDestinationAddImage(dst, image, nil)
                if CGImageDestinationFinalize(dst), let eventData {
                    try? eventData.write(to:url.deletingPathExtension().appendingPathExtension(movie ? "json" : "frame.json"), options:.atomic)
                }
            }
        }
    }
}

private final class DesktopWindow: NSWindow {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

private final class App: NSObject, NSApplicationDelegate {
    let resources = Bundle.main.resourceURL!
    let args = CommandLine.arguments
    var assets: RiverAssets!
    var snapshot: Snapshot?
    var swimming: Swimming!
    var motionTimer: Timer?
    private var fetchTimer: Timer?
    private var request: URLSessionDataTask?
    private var visualRequest: URLSessionDataTask?
    private let visualEvents = VisualEvents()
    private var visualGeneration = UUID()
    private var visualPoll = -1.0
    private var clock = MotionClock()
    private var pendingState: Snapshot?
    private var stateSent = 0.0, requireStateAfter = 0.0
    private var motionValid = false, live = false
    private var lastPair = 0.0, displayedMS = 0.0
    private var roster = [String:Fish]()
    private var offline: Bool { server != nil && !live }
    private var notice: String { snapshot == nil ? "離線 · 等待同步魚位" : "離線 · 魚位已凍結" }
    var surfaces: [CGDirectDisplayID: (DesktopWindow,RiverView,RiverRenderer)] = [:]
    var polling = false
    var sleeping = false
    var systemSleeping = false
    var sessionInactive = false
    var mouseMode = false
    var error: String?
    var selected: String?
    var menuItem: NSStatusItem!
    let player=HuntPlayer()
    let replayTitle="重播最近捕食"
    func updateHunt(_ now:Double) {
        let wide = selected == nil && !surfaces.isEmpty && surfaces.values.allSatisfy { $0.2.mode == "idle_full" && $0.2.cameraMix == 0 }
        let tested=player.tested
        if player.tick(now,panorama:wide,exercise:qa != nil && args.contains("--exercise-hunt"), serverTime:server == nil ? nil : clock.estimate(now)/1000) {
            rebuildMenu()
            if !tested && player.tested, let m=menuItem.menu, let i=m.items.firstIndex(where:{$0.title==replayTitle && $0.isEnabled}) {
                m.performActionForItem(at:i)
            }
        }
    }
    @objc func replayHunt(){
        guard !offline && selected==nil && player.ready else{return}
        visualEvents.stop()
        player.replay();rebuildMenu()
    }
    @objc func toggleFeedCloseup() {
        visualEvents.setAutoFeed(!visualEvents.autoFeed)
        rebuildMenu()
    }
    @objc func replayFeed() {
        guard live, selected == nil, player.frame == nil else { return }
        visualEvents.replay(nowMS:displayedMS)
        rebuildMenu()
    }
    @objc func stopVisual() { visualEvents.stop(); rebuildMenu() }
    @objc func stopHunt(){player.stop();rebuildMenu()}
    private var menuCheckStarted = false
    private var menuTest: [String:Any] = [:]
    var timer: Timer?
    var pollTimer: Timer?
    var support: URL!
    var server: String?
    var previewLog: URL?
    var stateFile: URL!
    var qa: URL?
    let started = ProcessInfo.processInfo.systemUptime
    private let windowLevel = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) - 1)

    func arg(_ key: String) -> String? {
        guard let i = args.firstIndex(of: key), i+1 < args.count else { return nil }
        return args[i+1]
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        do {
            assets = try RiverAssets(resources)
            swimming = Swimming(assets.clearance)
            let configuredPath = resources.appendingPathComponent("seed-world.json").path
            stateFile = URL(fileURLWithPath: arg("--state") ?? configuredPath)
            support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("World Aquarium Wallpaper")
            if let path = arg("--data-dir") { support = URL(fileURLWithPath: path, isDirectory: true) }
            if arg("--state") == nil {
                server = arg("--server") ?? "http://127.0.0.1:8878"
            } else {
                // Explicit file playback is sandboxed: it never queues commands for a live world.
                previewLog = arg("--events").map { URL(fileURLWithPath: $0) }
            }
            if let dir = arg("--diagnostics") {
                qa = URL(fileURLWithPath: dir, isDirectory: true)
                try FileManager.default.createDirectory(at: qa!, withIntermediateDirectories: true)
            }
            menuItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
            menuItem.button?.image = NSImage(systemSymbolName: "fish", accessibilityDescription: "World Aquarium v7")
            if menuItem.button?.image == nil { menuItem.button?.title = "河景" }
            menuItem.button?.toolTip = "世界生態缸 v7"
            rebuildMenu()
            updateScreens()
            let center = NotificationCenter.default
            center.addObserver(self, selector: #selector(updateScreens), name: NSApplication.didChangeScreenParametersNotification, object: nil)
            let workspace = NSWorkspace.shared.notificationCenter
            workspace.addObserver(self, selector: #selector(systemSleep), name: NSWorkspace.willSleepNotification, object: nil)
            workspace.addObserver(self, selector: #selector(systemWake), name: NSWorkspace.didWakeNotification, object: nil)
            workspace.addObserver(self, selector: #selector(sleep), name: NSWorkspace.screensDidSleepNotification, object: nil)
            workspace.addObserver(self, selector: #selector(wake), name: NSWorkspace.screensDidWakeNotification, object: nil)
            workspace.addObserver(self, selector: #selector(deactivateSession), name: NSWorkspace.sessionDidResignActiveNotification, object: nil)
            workspace.addObserver(self, selector: #selector(activateSession), name: NSWorkspace.sessionDidBecomeActiveNotification, object: nil)
            workspace.addObserver(self, selector: #selector(order), name: NSWorkspace.activeSpaceDidChangeNotification, object: nil)
            poll()
            if server != nil {
                fetchMotion()
                let timer = Timer(timeInterval:1, repeats:true) { [weak self] _ in self?.fetchMotion() }
                RunLoop.main.add(timer, forMode:.common)
                fetchTimer = timer
            }
            let motion = Timer(timeInterval: 1/40, repeats: true) { [weak self] _ in
                guard let self, !self.systemSleeping, !self.sleeping, !self.sessionInactive else { return }
                let now=ProcessInfo.processInfo.systemUptime
                if self.server == nil { self.swimming.advance(to:now) }
                else {
                    if self.motionValid && self.pendingState != nil && (now-self.lastPair > 3 || now-self.stateSent > 7) {
                        self.freeze()
                    }
                    guard self.live, self.presentMotion(now) else { return }
                }
                self.updateHunt(now)
                if self.live && self.visualEvents.tick(nowMS:self.displayedMS, hunting:self.player.frame != nil,
                                                       panorama:self.selected == nil && !self.surfaces.isEmpty) {
                    if self.visualEvents.frame?.event.kind == "natural_death" && self.selected == self.visualEvents.frame?.event.actor_id {
                        self.selectID(nil)
                    } else { self.rebuildMenu() }
                }
            }
            RunLoop.main.add(motion, forMode: .common)
            motionTimer = motion
            if qa != nil, let id = arg("--qa-follow") {
                let delay = max(0, started + 7 - ProcessInfo.processInfo.systemUptime)
                DispatchQueue.main.asyncAfter(deadline: .now()+delay) { [weak self] in
                    guard let self, self.snapshot?.online == true,
                          self.snapshot?.actor(id) != nil else { return }
                    self.selectID(id)
                }
            } else if args.contains("--exercise-swimming"), qa != nil, arg("--state") != nil {
                DispatchQueue.main.asyncAfter(deadline: .now()+17) { [weak self] in
                    guard let self, let id = self.snapshot?.actor("Tri-00000003")?.id ?? self.snapshot?.fish.first?.id else { return }
                    self.selectID(id)
                }
                DispatchQueue.main.asyncAfter(deadline: .now()+32) { [weak self] in self?.back() }
            }
            pollTimer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in self?.poll() }
            if qa != nil {
                timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.writeDiagnostics() }
            }
            if args.contains("--exercise-lifecycle"), qa != nil, arg("--data-dir") != nil {
                // QA posts to the app-local notification center, never to system power management.
                for (delay, note) in [(2.5, NSWorkspace.screensDidSleepNotification),
                                      (3.0, NSWorkspace.willSleepNotification),
                                      (5.0, NSWorkspace.didWakeNotification),
                                      (6.0, NSWorkspace.screensDidWakeNotification)] {
                    DispatchQueue.main.asyncAfter(deadline: .now()+delay) { workspace.post(name: note, object: nil) }
                }
                DispatchQueue.main.asyncAfter(deadline: .now()+7) { [weak self] in
                    guard let self, let target = self.snapshot?.actor("Tri-00000003") else { return }
                    self.selectID(target.id)
                }
            }
            if args.contains("--exercise"), qa != nil, previewLog != nil {
                // Exercise the same menu/view handlers against explicitly supplied QA files.
                DispatchQueue.main.asyncAfter(deadline: .now()+6) { [weak self] in
                    guard let self, let id = self.snapshot?.fish.first?.id else { return }
                    self.toggleMouse()
                    self.selectID(id)
                }
                DispatchQueue.main.asyncAfter(deadline: .now()+15) { [weak self] in self?.toggleMouse() }
            }
        } catch {
            NSLog("World Aquarium Wallpaper: %@", error.localizedDescription)
            exit(1)
        }
    }

    @objc func updateScreens() {
        var live = Set<CGDirectDisplayID>()
        for screen in NSScreen.screens {
            guard let n = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { continue }
            let id = CGDirectDisplayID(n.uint32Value)
            live.insert(id)
            if let (window, view, _) = surfaces[id] {
                window.setFrame(screen.frame, display: true)
                view.resizeDrawable()
                continue
            }
            guard let renderer = try? RiverRenderer(assets, swimming: swimming) else { continue }
            let win = DesktopWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
            win.setFrame(screen.frame, display: false)
            win.level = windowLevel
            win.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
            win.hidesOnDeactivate = false
            win.hasShadow = false
            win.isOpaque = true
            win.backgroundColor = .black
            win.isReleasedWhenClosed = false
            win.ignoresMouseEvents = !mouseMode
            win.title = "World Aquarium Wallpaper"
            let view = RiverView(frame: CGRect(origin: .zero, size: screen.frame.size), device: assets.device)
            view.autoresizingMask = [.width, .height]
            view.autoResizeDrawable = false
            view.colorPixelFormat = .bgra8Unorm_srgb
            (view.layer as? CAMetalLayer)?.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
            view.depthStencilPixelFormat = .depth32Float
            view.preferredFramesPerSecond = 24
            view.framebufferOnly = qa == nil
            view.delegate = renderer
            view.isPaused = systemSleeping || sleeping || sessionInactive
            view.click = { [weak self] point in self?.click(on: id, at: point) }
            renderer.player = player
            renderer.visual = visualEvents
            renderer.recordVisual = id == CGMainDisplayID() && qa != nil && args.contains("--exercise-visual")
            renderer.recordHunt = id == CGMainDisplayID() && qa != nil && args.contains("--exercise-hunt")
            let badge=renderer.caption
            badge.font = .monospacedSystemFont(ofSize:13,weight:.medium)
            badge.textColor = .white;badge.backgroundColor=NSColor.black.withAlphaComponent(0.58)
            badge.drawsBackground=true;badge.isHidden = !offline
            if offline { badge.stringValue = notice }
            badge.frame=CGRect(x:28,y:54,width:365,height:24)
            view.addSubview(badge)
            win.contentView = view
            win.orderFrontRegardless()
            view.resizeDrawable()
            renderer.snapshot = snapshot
            renderer.select(selected)
            if id == CGMainDisplayID() {
                renderer.captureDirectory = qa
                renderer.recordLifecycle = qa != nil && args.contains("--exercise-lifecycle")
                renderer.recordSwimming = qa != nil && arg("--state") != nil && args.contains("--exercise-swimming")
            }
            surfaces[id] = (win, view, renderer)
        }
        for id in Array(surfaces.keys) where !live.contains(id) {
            if let (win, view, _) = surfaces.removeValue(forKey: id) { view.isPaused = true; win.close() }
        }
    }

    @objc func order() { for (win, _, _) in surfaces.values { win.orderFrontRegardless() } }
    func updatePause() {
        swimming.resetWallClock()
        if server != nil && (systemSleeping || sleeping || sessionInactive) {
            request?.cancel()
            requireStateAfter = ProcessInfo.processInfo.systemUptime
            pendingState = nil
            freeze()
        }
        for (_, view, _) in surfaces.values { view.isPaused = systemSleeping || sleeping || sessionInactive }
    }
    @objc func sleep() { sleeping = true; updatePause() }
    @objc func systemSleep() { systemSleeping = true; updatePause() }
    @objc func systemWake() { systemSleeping = false; resume() }
    @objc func wake() { sleeping = false; resume() }
    func resume() {
        updateScreens()
        updatePause()
        if !systemSleeping && !sleeping && !sessionInactive { order(); poll() }
    }
    @objc func deactivateSession() { sessionInactive = true; updatePause() }
    @objc func activateSession() { sessionInactive = false; updateScreens(); updatePause(); poll() }

    private func fetchMotion() {
        guard request == nil, !systemSleeping, !sleeping, !sessionInactive,
              let server, let base = URL(string:server) else { return }
        let url = base.appendingPathComponent("motion")
        let req = URLRequest(url:url, cachePolicy:.reloadIgnoringLocalCacheData, timeoutInterval:1.8)
        let sent = ProcessInfo.processInfo.systemUptime
        request = URLSession.shared.dataTask(with:req) { [weak self] data, response, _ in
            let received = ProcessInfo.processInfo.systemUptime
            let window = (response as? HTTPURLResponse)?.statusCode == 200
                ? data.flatMap { try? MotionWindow.parse($0) } : nil
            DispatchQueue.main.async {
                guard let self else {return}
                self.request = nil
                let era = self.clock.window?.epoch
                guard sent >= self.requireStateAfter, let window,
                      self.clock.accept(window, sent:sent, received:received) else {
                    self.freeze(); return
                }
                if let era, era != window.epoch {
                    self.freeze()
                    self.pendingState = nil
                    self.requireStateAfter = received
                    self.poll()
                }
                self.motionValid = true
                if self.pendingState == nil { self.poll() }
                else { self.pair() }
            }
        }
        request?.resume()
    }

    private func freeze(transition: Bool = false) {
        let refresh = live || (!transition && player.latest != nil)
        live = false
        clearVisual()
        if !transition {
            if live || motionValid { pendingState = nil }
            motionValid = false
            player.disconnect()
        }
        if refresh { rebuildMenu() }
    }

    // Polls straddle day boundaries. Freeze until both digests agree, retaining
    // hunt continuity only during a brief, healthy handover.
    private func pair() {
        let now = ProcessInfo.processInfo.systemUptime
        guard motionValid, let w = clock.window, let state = pendingState,
              now-stateSent <= 7, clock.estimate(now)-Double(w.now) < 3000 else { freeze();return }
        guard state.digest == w.digest else {
            freeze(transition:now-lastPair <= 3)
            if now-stateSent > 0.5 {poll()}
            return
        }
        guard w.matches(state) else {freeze();return}
        let changed = !live || snapshot?.digest != state.digest || snapshot?.day != state.day || snapshot?.revision != state.revision
        if changed {
            roster = Dictionary((state.fish + (state.trackable ?? [])).map { ($0.key,$0) },
                                uniquingKeysWith:{a,_ in a})
        }
        guard presentMotion(now) else {return}
        live = true
        lastPair = now
        error = nil
        let stale = !visualEvents.matches(w,state)
        if stale && (visualEvents.bound || (changed && visualRequest != nil)) {
            clearVisual()
            if !changed { rebuildMenu() }
        }
        if changed || snapshot?.minute != state.minute || snapshot?.darkness != state.darkness {
            publish(state, changed:changed, hunts:w.hunts)
        }
        if stale && visualPoll != stateSent && w.visual != nil && w.visual_digest != nil {
            fetchVisual(state)
        }
    }

    private func presentMotion(_ now:Double) -> Bool {
        let ms = clock.estimate(now)
        guard let w = clock.window, let samples = w.samples(at:ms) else {freeze();return false}
        var bodies = [String:Swimming.Body]()
        for (t,a) in zip(w.tracks,samples) {
            guard let f = roster[t.key] else {continue}
            bodies[t.key] = Swimming.Body(fish:f,rng:0,p:a.p,v:a.v,heading:a.dir,goal:a.p,
                                          size:t.size,phase:a.phase)
        }
        displayedMS = ms
        swimming.present(bodies, at:ms)
        return true
    }

    func poll() {
        guard !polling, !systemSleeping, !sleeping, !sessionInactive else { return }
        polling = true
        let sent = ProcessInfo.processInfo.systemUptime
        let previous = snapshot?.day
        let script = resources.appendingPathComponent("ecology/wallpaper/state.py").path
        let source = stateFile.path
        let options = server.map { ["--server", $0, "--directory", support.path] }
            ?? (previous.map { ["--previous-day", String($0)] } ?? [])
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let result = Result<Snapshot?, Error> {
                let p = Process()
                p.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
                p.arguments = ["-B", script, source] + options
                let output = Pipe()
                p.standardOutput = output
                try p.run()
                let data = output.fileHandleForReading.readDataToEndOfFile()
                p.waitUntilExit()
                guard p.terminationStatus == 0 else { throw issue("無法讀取 R2 狀態；保留上一個有效畫面") }
                if data.isEmpty { return nil }
                let state = try JSONDecoder().decode(Snapshot.self, from: data)
                guard state.schema == "world-aquarium.wallpaper.v1" else { throw issue("不支援的狀態格式") }
                let codes = ["PN","CM","TA","CH","SF","RM","MA","MF","AO","HM","OB"]
                guard state.catalog == codes, (state.fish + (state.trackable ?? [])).allSatisfy({
                    codes.indices.contains($0.visualKind) && codes[$0.visualKind] == $0.species &&
                    (0..<6).contains($0.kind) && $0.lengthCM >= 0
                }) else { throw issue("R2 species mapping mismatch") }
                return state
            }
            DispatchQueue.main.async { [weak self] in self?.finishPoll(result, sent:sent) }
        }
    }

    private func clearVisual() {
        visualRequest?.cancel()
        visualGeneration = UUID()
        visualRequest = nil
        visualPoll = -1
        visualEvents.reset()
    }

    private func fetchVisual(_ state: Snapshot) {
        guard visualRequest == nil, let server, let base = URL(string: server) else { return }
        let generation = visualGeneration
        visualPoll = stateSent
        let req = URLRequest(url: base.appendingPathComponent("events/visual"), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 1.8)
        visualRequest = URLSession.shared.dataTask(with: req) { [weak self] data, response, _ in
            guard let self else { return }
            let packet = (response as? HTTPURLResponse)?.statusCode == 200 ? data : nil
            DispatchQueue.main.async {
                guard generation == self.visualGeneration else { return }
                self.visualRequest = nil
                guard self.live, let packet, let w = self.clock.window, let current = self.pendingState,
                      state.digest == current.digest, state.day == current.day else { return }
                do {
                    let now = self.clock.estimate(ProcessInfo.processInfo.systemUptime)
                    try self.visualEvents.accept(packet, snapshot:current, motion:w, nowMS:now)
                    self.rebuildMenu()
                } catch { /* Invalid visuals never interrupt motion or hunts. */ }
            }
        }
        visualRequest?.resume()
    }

    func finishPoll(_ result: Result<Snapshot?, Error>, sent:Double) {
        polling = false
        guard sent >= requireStateAfter else { poll();return }
        let oldError = error
        switch result {
        case .failure(let failure):
            error = failure.localizedDescription
            pendingState = nil
            freeze()
        case .success(let state):
            error = nil
            if server != nil {
                guard let state, state.online == true, state.estimated != true,
                      state.day >= (snapshot?.day ?? 0) else {
                    pendingState = nil
                    freeze();return
                }
                stateSent = sent
                pendingState = state
                if !motionValid {fetchMotion()}
                else {pair()}
                return
            }
            if let state {
                let changed = snapshot?.digest != state.digest || snapshot?.day != state.day ||
                    snapshot?.revision != state.revision || snapshot?.online != state.online ||
                    snapshot?.estimated != state.estimated || snapshot?.pending != state.pending || oldError != nil
                if changed || snapshot?.minute != state.minute || snapshot?.darkness != state.darkness {
                    swimming.receive(state)
                    publish(state, changed:changed, hunts:nil)
                }
                return
            }
        }
        if oldError != error { rebuildMenu() }
    }

    private func publish(_ state:Snapshot, changed:Bool, hunts:[String:Int]?) {
        snapshot = state
        for (_,_,renderer) in surfaces.values { renderer.snapshot = state }
        guard changed else {
            menuItem.menu?.items.first?.title = state.clockTitle
            return
        }
        player.observe(state, hunts:hunts)
        if let selected, state.confirmedDeath(selected) != nil {
            self.selected = nil
            if mouseMode { toggleMouse() }
        }
        rebuildMenu()
        if qa != nil, args.contains("--exercise-menu"), !menuCheckStarted {
            menuCheckStarted = true
            DispatchQueue.main.asyncAfter(deadline: .now()+0.6) { [weak self] in self?.exerciseMenu() }
        }
    }

    // Opt-in QA: open the installed status menu, then dispatch its actual submenu item.
    // No direct selection, accessibility permission or synthetic global input.
    private func exerciseMenu() {
        guard let menu = menuItem.menu, let button = menuItem.button else { return }
        let opened = NotificationCenter.default.addObserver(forName: NSMenu.didBeginTrackingNotification,
                                                            object: menu, queue: .main) { [weak self] _ in
            self?.menuTest["beganTracking"] = true
        }
        let dismiss = Timer(timeInterval: 0.55, repeats: false) { [weak self] _ in
            guard let self else { return }
            self.menuTest["enabledDuringTracking"] = menu.item(withTitle:"跟隨魚群")?.isEnabled == true
            menu.cancelTracking()
            DispatchQueue.main.asyncAfter(deadline: .now()+0.2) { [weak self] in
                NotificationCenter.default.removeObserver(opened)
                guard let self, let parent = menu.item(withTitle:"跟隨魚群"), let sub = parent.submenu else { return }
                menu.update()
                sub.update()
                self.menuTest["parentEnabled"] = parent.isEnabled
                self.menuTest["enabledChildren"] = sub.items.filter { $0.isEnabled }.count
                self.menuTest["children"] = sub.numberOfItems
                guard parent.isEnabled, let index = sub.items.firstIndex(where: {
                    ($0.representedObject as? String) == "Tri-00000003" && $0.isEnabled
                }) else { return }
                self.menuTest["clicked"] = sub.item(at:index)?.title ?? ""
                sub.performActionForItem(at:index)
                let refreshed = self.menuItem.menu?.item(withTitle:"跟隨魚群")
                self.menuTest["checkedAfterClick"] = refreshed?.submenu?.items.contains {
                    ($0.representedObject as? String) == "Tri-00000003" && $0.state == .on
                } == true
                self.menuTest["enabledAfterRebuild"] = refreshed?.isEnabled == true
            }
        }
        RunLoop.main.add(dismiss, forMode: .common)
        RunLoop.main.add(dismiss, forMode: .eventTracking)
        button.performClick(nil)
    }

    func rebuildMenu() {
        let menu = NSMenu()
        // Labels are disabled; submenu parents are navigation, not labels.
        menu.autoenablesItems = false
        func attachSubmenu(_ title: String, _ children: NSMenu) {
            let parent = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            parent.submenu = children
            parent.isEnabled = children.numberOfItems > 0
            menu.addItem(parent)
        }
        @discardableResult func item(_ title: String, _ action: Selector? = nil) -> NSMenuItem {
            let it = NSMenuItem(title: title, action: action, keyEquivalent: "")
            if action != nil { it.target = self } else { it.isEnabled = false }
            menu.addItem(it)
            return it
        }
        if let s = snapshot {
            item(s.clockTitle)
        } else { item("等待 R2 狀態") }
        if offline { item(notice) }
        if let error { item(error) }
        item(mouseMode ? "關閉桌布點擊（還原穿透）" : "開啟桌布點擊", #selector(toggleMouse))
        // r2 deliberately has no player feeding or species injection controls.
        if let s = snapshot, server != nil {
            let connection = live ? "已連線" : "離線"
            item("\(connection) · 版本 \(s.revision ?? 0)")
            item("水體視覺指標 \(String(format:"%.2f",s.moina)) · 存活 \(s.population.values.reduce(0,+)) 尾")
        } else if server == nil { item("檔案回放 · 不送出共享指令") }
        item("回到固定全景", #selector(back))
        let replay=item(replayTitle,#selector(replayHunt))
        player.buttonEnabled = !offline && player.ready && selected==nil
        replay.isEnabled=player.buttonEnabled
        if player.frame != nil {item("停止捕食回放",#selector(stopHunt))}
        let autoFeed = item("自動進食特寫", #selector(toggleFeedCloseup))
        autoFeed.state = visualEvents.autoFeed ? .on : .off
        let feed = item("重播最近進食", #selector(replayFeed))
        feed.isEnabled = live && visualEvents.latestFeed != nil && visualEvents.frame == nil &&
            selected == nil && player.frame == nil
        if visualEvents.frame != nil { item("停止事件重演", #selector(stopVisual)) }
        if let e = visualEvents.latestDeath {
            item("最近自然死亡 · 第 \(e.time/24) 日 · \(e.species) · \(e.actor_id) · \(e.cause ?? "")")
        }
        for (_,view,r) in surfaces.values {
            let only = qa == nil && visualEvents.frame?.event.kind != "natural_death"
            if view.framebufferOnly != only { view.framebufferOnly = only }
            if offline { r.caption.stringValue=notice; r.caption.isHidden=false; continue }
            if player.frame == nil, let e = visualEvents.frame?.event, e.kind == "feeding" {
                r.caption.stringValue = "  ▶ 進食重演 · \(e.species) · \(e.actor_id) · \(e.layer)"
                r.caption.isHidden = false
                continue
            }
            r.caption.isHidden=player.frame==nil
            if let e=player.frame?.event {
                r.caption.stringValue=String(format:"  ▶ 捕食回放   第 %d 日 %02d:00   %@ → %@    %@",e.time/24,e.time%24,e.pred_species,e.prey_species,e.layer)
            }
        }
        if let fish = snapshot?.trackable ?? snapshot?.fish.filter({ $0.member == 0 }), !fish.isEmpty {
            let sub = NSMenu()
            for f in fish {
                let option = NSMenuItem(title: "\(f.species) · \(f.id)", action: #selector(selectItem(_:)), keyEquivalent: "")
                option.target = self
                option.representedObject = f.id
                option.state = f.id == selected ? .on : .off
                sub.addItem(option)
            }
            attachSubmenu("跟隨魚群", sub)
        }
        menu.addItem(.separator())
        item("結束動態桌布", #selector(quit))
        menuItem.menu = menu
    }

    @objc func toggleMouse() {
        mouseMode.toggle()
        for (win,_,_) in surfaces.values { win.ignoresMouseEvents = !mouseMode }
        rebuildMenu()
    }
    @objc func selectItem(_ item: NSMenuItem) { selectID(item.representedObject as? String) }
    @objc func back() { selectID(nil) }
    @objc func quit() { NSApp.terminate(nil) }
    func selectID(_ id: String?) {
        if player.frame != nil {player.stop()}
        if id != nil { visualEvents.stop() }
        selected = id
        for (_,_,renderer) in surfaces.values { renderer.select(id) }
        rebuildMenu()
    }

    func click(on display: CGDirectDisplayID, at point: SIMD2<Float>) {
        guard mouseMode, let (_,_,renderer) = surfaces[display] else { return }
        renderer.ripple(point)
        selectID(renderer.fish(at: point))
    }
    func writeDiagnostics() {
        guard let qa else { return }
        if args.contains("--startup-check") && ProcessInfo.processInfo.systemUptime - started > 15 {
            timer?.invalidate()
            timer = nil
            self.qa = nil
            for (_,_,r) in surfaces.values {r.captureDirectory = nil}
            return
        }
        let windows = (CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]]) ?? []
        let ownIDs = Set(windows.compactMap { w -> Int? in
            (w[kCGWindowOwnerPID as String] as? Int) == Int(ProcessInfo.processInfo.processIdentifier)
                ? w[kCGWindowNumber as String] as? Int : nil
        })
        let data: [String: Any] = [
            "hunt":player.status,"menu_test": menuTest,
            "visual":visualEvents.status,
            "latest_natural_death":visualEvents.latestDeath?.event_id ?? "",
            "swim_tick": swimming.tick,
            "swim_skipped": swimming.skippedSteps,
            "swim_bodies": (args.contains("--exercise-swimming") || args.contains("--startup-check")) ? (snapshot?.fish ?? []).compactMap { f -> [String:Any]? in
                guard let b = swimming.bodies[f.key] else { return nil }
                return ["key":f.key,"species":f.species,"slot":f.visualKind,"length":f.lengthCM,"cell":f.cell,"xyz":[b.p.x,b.p.y,b.p.z],"velocity":[b.v.x,b.v.y,b.v.z],
                        "behavior":b.behavior.rawValue,"margin":assets.clearance.distance(b.p)-b.radius]
            } : [],
            "pid": Int(ProcessInfo.processInfo.processIdentifier),
            "uptime": ProcessInfo.processInfo.systemUptime - started,
            "desktop_level": windowLevel.rawValue, "icon_level": CGWindowLevelForKey(.desktopIconWindow),
            "world_day": snapshot?.day as Any? ?? NSNull(),
            "sleeping": sleeping, "system_sleeping": systemSleeping,
            "clock_title": snapshot?.clockTitle ?? "",
            "minute": snapshot?.minute as Any? ?? NSNull(),
            "darkness": snapshot?.darkness as Any? ?? NSNull(),
            "night": snapshot?.night as Any? ?? NSNull(), "flood": snapshot?.flood as Any? ?? NSNull(),
            "estimated": snapshot?.estimated ?? false,
            "fish": snapshot?.fish.map { $0.id } ?? [],
            "state_error": error as Any? ?? NSNull(),
            "online": offline ? false : (snapshot?.online as Any? ?? NSNull()),
            "motion_epoch": clock.window?.epoch.uuidString as Any? ?? NSNull(),
            "motion_live": live, "motion_ms": displayedMS,
            "pending": snapshot?.pending as Any? ?? NSNull(),
            "revision": snapshot?.revision as Any? ?? NSNull(),
            "digest": snapshot?.digest as Any? ?? NSNull(),
            "population": snapshot?.population ?? [:],
            "ecology": ["water":snapshot?.water, "food":snapshot?.food, "film":snapshot?.film,
                        "litter":snapshot?.litter, "sediment":snapshot?.sediment],
            "moina": snapshot?.moina as Any? ?? NSNull(),
            "surfaces": surfaces.sorted { $0.key < $1.key }.map { id, s -> [String: Any] in
                ["display": id, "window": s.0.windowNumber, "on_screen": ownIDs.contains(s.0.windowNumber),
                 "mouse_passthrough": s.0.ignoresMouseEvents, "frame": NSStringFromRect(s.0.frame),
                 "fixed_x": s.2.fixedX as Any? ?? NSNull(),
                 "camera_mix":s.2.cameraMix,"target":s.2.targetPosition,"eye":s.2.eyePosition,
                 "age":s.2.tracked?.age ?? -1,"zone":s.2.tracked.map { $0.deep ? "deep" : "window" } ?? "",
                 "species":s.2.tracked?.species ?? "", "death_cause":s.2.lastDeath?.cause ?? "",
                 "death_day":s.2.lastDeath?.day ?? -1,
                 "paused": s.1.isPaused, "followed": s.2.followed as Any? ?? NSNull(),
                 "draw_counts": s.2.drawCounts,
                 "presented": s.2.presented, "mode": s.2.mode, "death_returns": s.2.deathReturns,
                 "gpu_error": s.2.gpuError as Any? ?? NSNull()]
            }
        ]
        if let json = try? JSONSerialization.data(withJSONObject: data, options: [.prettyPrinted, .sortedKeys]) {
            try? json.write(to: qa.appendingPathComponent("status.json"), options: .atomic)
        }
    }
}

@main
struct WallpaperMain {
    static func main() {
        let app = NSApplication.shared
        let delegate = App()
        app.setActivationPolicy(.accessory)
        app.delegate = delegate
        app.run()
    }
}
