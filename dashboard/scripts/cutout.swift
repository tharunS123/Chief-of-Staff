#!/usr/bin/env swift

import CoreGraphics
import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

// MARK: - Configuration

private struct CutoutSpec: Sendable {
  let fileName: String
  let maxDimension: Int

  var baseName: String {
    (fileName as NSString).deletingPathExtension
  }

  var outputFileName: String {
    "\(baseName).png"
  }
}

private struct ProcessingConfig: Sendable {
  let inputDirectory: URL
  let outputDirectory: URL
  let alphaThreshold: UInt8 = 12
  let paddingPixels: Int = 20
  let holeBackgroundDistanceThreshold: Double = 14.0
  let specs: [CutoutSpec]

  static let defaultSpecs: [CutoutSpec] = [
    CutoutSpec(fileName: "chief-of-staff-lander.jpg", maxDimension: 800),
    CutoutSpec(fileName: "agent-bot.jpg", maxDimension: 512),
    CutoutSpec(fileName: "ux-designer.jpg", maxDimension: 800),
    CutoutSpec(fileName: "design-systems.jpg", maxDimension: 800),
    CutoutSpec(fileName: "systems-architect.jpg", maxDimension: 800),
    CutoutSpec(fileName: "data-architect.jpg", maxDimension: 800),
    CutoutSpec(fileName: "frontend-developer.jpg", maxDimension: 800),
    CutoutSpec(fileName: "swift-macos-engineer.jpg", maxDimension: 800),
    CutoutSpec(fileName: "voice-ai-engineer.jpg", maxDimension: 800),
    CutoutSpec(fileName: "privacy-engineer.jpg", maxDimension: 800),
  ]
}

// MARK: - Errors & Results

private enum CutoutError: Error, CustomStringConvertible {
  case missingInputFile(URL)
  case unreadableImage(URL)
  case noForegroundInstances(String)
  case maskGenerationFailed(String, underlying: String)
  case emptyMask(String)
  case filterFailed(String)
  case destinationCreationFailed(URL)
  case imageWriteFailed(URL)
  case invalidArguments(String)
  case coverageOutOfRange(file: String, opaquePercent: Double)
  case opaqueCorner(file: String, corner: String, alpha: UInt8)

  var description: String {
    switch self {
    case .missingInputFile(let url):
      "Missing input file: \(url.path)"
    case .unreadableImage(let url):
      "Could not decode image: \(url.path)"
    case .noForegroundInstances(let name):
      "Vision found zero foreground instances in \(name)"
    case .maskGenerationFailed(let name, let underlying):
      "Failed to generate foreground mask for \(name): \(underlying)"
    case .emptyMask(let name):
      "Generated mask has no pixels above alpha threshold for \(name)"
    case .filterFailed(let stage):
      "CoreImage filter failed during \(stage)"
    case .destinationCreationFailed(let url):
      "Could not create PNG destination at \(url.path)"
    case .imageWriteFailed(let url):
      "Failed to finalize PNG write at \(url.path)"
    case .invalidArguments(let message):
      "Invalid arguments: \(message)"
    case .coverageOutOfRange(let file, let opaquePercent):
      String(format: "Unexpected opaque coverage %.2f%% for %@", opaquePercent, file)
    case .opaqueCorner(let file, let corner, let alpha):
      "Expected transparent corner \(corner) in \(file), found alpha=\(alpha)"
    }
  }
}

private struct PixelRect: Sendable {
  let minX: Int
  let minY: Int
  let maxX: Int
  let maxY: Int

  var width: Int { maxX - minX + 1 }
  var height: Int { maxY - minY + 1 }
}

private struct AlphaMetrics: Sendable {
  let width: Int
  let height: Int
  let nonTransparentPixels: Int
  let solidPixels: Int
  let softEdgePixels: Int
  let topLeftAlpha: UInt8
  let topRightAlpha: UInt8
  let bottomLeftAlpha: UInt8
  let bottomRightAlpha: UInt8

  var totalPixels: Int { width * height }

  var nonTransparentPercent: Double {
    guard totalPixels > 0 else { return 0 }
    return (Double(nonTransparentPixels) / Double(totalPixels)) * 100.0
  }

  var solidPercent: Double {
    guard totalPixels > 0 else { return 0 }
    return (Double(solidPixels) / Double(totalPixels)) * 100.0
  }
}

private struct CutoutReport: Sendable {
  let outputFileName: String
  let inputWidth: Int
  let inputHeight: Int
  let instanceCount: Int
  let restoredHoleCount: Int
  let cropRect: PixelRect
  let metrics: AlphaMetrics
  let outputBytes: Int
}

// MARK: - Helpers

private func writeError(_ message: String) {
  FileHandle.standardError.write(Data((message + "\n").utf8))
}

private func loadOrientedCIImage(from url: URL) throws -> CIImage {
  guard FileManager.default.fileExists(atPath: url.path) else {
    throw CutoutError.missingInputFile(url)
  }
  guard let image = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else {
    throw CutoutError.unreadableImage(url)
  }
  let origin = image.extent.origin
  if origin.x != 0 || origin.y != 0 {
    return image.transformed(by: CGAffineTransform(translationX: -origin.x, y: -origin.y))
  }
  return image
}

private func generateAllInstancesMask(
  from inputURL: URL,
  fileName: String
) throws -> (mask: CIImage, instanceCount: Int) {
  let handler = VNImageRequestHandler(url: inputURL, options: [:])
  let request = VNGenerateForegroundInstanceMaskRequest()

  do {
    try handler.perform([request])
  } catch {
    throw CutoutError.maskGenerationFailed(fileName, underlying: error.localizedDescription)
  }

  guard let observation = request.results?.first else {
    throw CutoutError.noForegroundInstances(fileName)
  }

  let allInstances = observation.allInstances
  guard !allInstances.isEmpty else {
    throw CutoutError.noForegroundInstances(fileName)
  }

  let pixelBuffer: CVPixelBuffer
  do {
    pixelBuffer = try observation.generateScaledMaskForImage(
      forInstances: allInstances,
      from: handler
    )
  } catch {
    throw CutoutError.maskGenerationFailed(fileName, underlying: error.localizedDescription)
  }

  var maskImage = CIImage(cvPixelBuffer: pixelBuffer)
  let origin = maskImage.extent.origin
  if origin.x != 0 || origin.y != 0 {
    maskImage = maskImage.transformed(by: CGAffineTransform(translationX: -origin.x, y: -origin.y))
  }

  return (mask: maskImage, instanceCount: allInstances.count)
}

private func applySoftMask(
  foreground: CIImage,
  mask: CIImage
) throws -> CIImage {
  // Resize mask only if Vision returned a subtly different extent.
  let targetExtent = foreground.extent.integral
  var alignedMask = mask
  if alignedMask.extent.integral != targetExtent {
    let scaleX = targetExtent.width / alignedMask.extent.width
    let scaleY = targetExtent.height / alignedMask.extent.height
    alignedMask = alignedMask.transformed(by: CGAffineTransform(scaleX: scaleX, y: scaleY))
  }

  let blendFilter = CIFilter.blendWithMask()
  blendFilter.inputImage = foreground
  blendFilter.backgroundImage = CIImage.empty()
  blendFilter.maskImage = alignedMask

  guard let output = blendFilter.outputImage?.cropped(to: targetExtent) else {
    throw CutoutError.filterFailed("blendWithMask")
  }
  return output
}

/// Restores interior mask holes whose source pixels differ significantly from
/// the smooth studio backdrop gradient (e.g. dark-slate hex platform slabs),
/// while leaving genuine sky/frame openings transparent.
private func restoreEnclosedForegroundHoles(
  sourceImage: CIImage,
  maskImage: CIImage,
  context: CIContext,
  colorSpace: CGColorSpace,
  alphaThreshold: UInt8,
  backgroundDistanceThreshold: Double
) throws -> (mask: CIImage, restoredHoleCount: Int) {
  let targetExtent = sourceImage.extent.integral
  var alignedMask = maskImage
  if alignedMask.extent.integral != targetExtent {
    let scaleX = targetExtent.width / alignedMask.extent.width
    let scaleY = targetExtent.height / alignedMask.extent.height
    alignedMask = alignedMask.transformed(by: CGAffineTransform(scaleX: scaleX, y: scaleY))
  }

  let sourceBitmap = try renderRGBA8Bitmap(
    image: sourceImage,
    context: context,
    colorSpace: colorSpace
  )
  let maskBitmap = try renderRGBA8Bitmap(
    image: alignedMask,
    context: context,
    colorSpace: colorSpace
  )

  let width = sourceBitmap.width
  let height = sourceBitmap.height
  let src = sourceBitmap.bytes
  let msk = maskBitmap.bytes

  // Precompute averaged left/right border colors per row for a noise-resistant backdrop model.
  let margin = min(16, max(4, width / 64))
  var leftBorder = [(r: Double, g: Double, b: Double)](repeating: (0, 0, 0), count: height)
  var rightBorder = [(r: Double, g: Double, b: Double)](repeating: (0, 0, 0), count: height)
  for y in 0..<height {
    let row = y * width * 4
    var lr = 0.0, lg = 0.0, lb = 0.0
    var rr = 0.0, rg = 0.0, rb = 0.0
    for dx in 0..<margin {
      let li = row + (dx + 4) * 4
      lr += Double(src[li])
      lg += Double(src[li + 1])
      lb += Double(src[li + 2])
      let ri = row + (width - 5 - dx) * 4
      rr += Double(src[ri])
      rg += Double(src[ri + 1])
      rb += Double(src[ri + 2])
    }
    let inv = 1.0 / Double(margin)
    leftBorder[y] = (lr * inv, lg * inv, lb * inv)
    rightBorder[y] = (rr * inv, rg * inv, rb * inv)
  }

  var visited = [Bool](repeating: false, count: width * height)
  var patchMask = [UInt8](repeating: 0, count: width * height)
  var restoredCount = 0
  let invWidth = width > 1 ? 1.0 / Double(width - 1) : 0.0

  // Use the red channel of rendered grayscale mask (CIContext renders 1-channel masks to R=G=B).
  for y in 0..<height {
    for x in 0..<width {
      let startIdx = y * width + x
      if visited[startIdx] || msk[startIdx * 4] > alphaThreshold { continue }

      var queue = [startIdx]
      visited[startIdx] = true
      var head = 0
      var touchesBorder = false
      var distanceSum = 0.0

      while head < queue.count {
        let cur = queue[head]
        head += 1
        let cx = cur % width
        let cy = cur / width
        if cx == 0 || cy == 0 || cx == width - 1 || cy == height - 1 {
          touchesBorder = true
        }

        let pi = cur * 4
        let t = Double(cx) * invWidth
        let lb = leftBorder[cy]
        let rb = rightBorder[cy]
        let dr = Double(src[pi]) - (lb.r * (1.0 - t) + rb.r * t)
        let dg = Double(src[pi + 1]) - (lb.g * (1.0 - t) + rb.g * t)
        let db = Double(src[pi + 2]) - (lb.b * (1.0 - t) + rb.b * t)
        distanceSum += (dr * dr + dg * dg + db * db).squareRoot()

        if cx > 0 {
          let ni = cur - 1
          if !visited[ni] && msk[ni * 4] <= alphaThreshold {
            visited[ni] = true
            queue.append(ni)
          }
        }
        if cx + 1 < width {
          let ni = cur + 1
          if !visited[ni] && msk[ni * 4] <= alphaThreshold {
            visited[ni] = true
            queue.append(ni)
          }
        }
        if cy > 0 {
          let ni = cur - width
          if !visited[ni] && msk[ni * 4] <= alphaThreshold {
            visited[ni] = true
            queue.append(ni)
          }
        }
        if cy + 1 < height {
          let ni = cur + width
          if !visited[ni] && msk[ni * 4] <= alphaThreshold {
            visited[ni] = true
            queue.append(ni)
          }
        }
      }

      guard !touchesBorder else { continue }
      let avgDistance = distanceSum / Double(queue.count)
      if avgDistance > backgroundDistanceThreshold {
        restoredCount += 1
        for idx in queue {
          patchMask[idx] = 255
        }
      }
    }
  }

  guard restoredCount > 0 else {
    return (mask: alignedMask, restoredHoleCount: 0)
  }

  // Expand each restored hole through its surrounding Vision feather collar
  // (up to 10px out, stopping at solid opaque pixels) so zero seam rings remain.
  var expandedPatch = patchMask
  var collarQueue: [(idx: Int, dist: Int)] = []
  var inPatch = [Bool](repeating: false, count: width * height)
  for idx in 0..<(width * height) where patchMask[idx] == 255 {
    inPatch[idx] = true
    collarQueue.append((idx: idx, dist: 0))
  }
  var collarHead = 0
  let maxCollarDistance = 10
  let solidAlphaThreshold: UInt8 = 250

  while collarHead < collarQueue.count {
    let item = collarQueue[collarHead]
    collarHead += 1
    guard item.dist < maxCollarDistance else { continue }
    let cx = item.idx % width
    let cy = item.idx / width

    let neighbors = [
      cx > 0 ? item.idx - 1 : -1,
      cx + 1 < width ? item.idx + 1 : -1,
      cy > 0 ? item.idx - width : -1,
      cy + 1 < height ? item.idx + width : -1,
    ]
    for ni in neighbors where ni >= 0 && !inPatch[ni] {
      // Only absorb the soft anti-aliased transition (< 250) belonging to this hole.
      if msk[ni * 4] < solidAlphaThreshold {
        inPatch[ni] = true
        expandedPatch[ni] = 255
        collarQueue.append((idx: ni, dist: item.dist + 1))
      }
    }
  }

  let patchData = Data(expandedPatch)
  guard
    let graySpace = CGColorSpace(name: CGColorSpace.linearGray),
    let provider = CGDataProvider(data: patchData as CFData),
    let patchCG = CGImage(
      width: width,
      height: height,
      bitsPerComponent: 8,
      bitsPerPixel: 8,
      bytesPerRow: width,
      space: graySpace,
      bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
      provider: provider,
      decode: nil,
      shouldInterpolate: false,
      intent: .defaultIntent
    )
  else {
    throw CutoutError.filterFailed("restoreEnclosedForegroundHoles")
  }

  let maxFilter = CIFilter.maximumCompositing()
  maxFilter.inputImage = alignedMask
  maxFilter.backgroundImage = CIImage(cgImage: patchCG)
  guard let mergedMask = maxFilter.outputImage?.cropped(to: targetExtent) else {
    throw CutoutError.filterFailed("maximumCompositing")
  }

  return (mask: mergedMask, restoredHoleCount: restoredCount)
}

private func renderRGBA8Bitmap(
  image: CIImage,
  context: CIContext,
  colorSpace: CGColorSpace
) throws -> (bytes: [UInt8], width: Int, height: Int) {
  let extent = image.extent.integral
  let width = max(1, Int(extent.width))
  let height = max(1, Int(extent.height))
  let bytesPerRow = width * 4
  var bitmap = [UInt8](repeating: 0, count: bytesPerRow * height)

  bitmap.withUnsafeMutableBytes { rawBuffer in
    guard let baseAddress = rawBuffer.baseAddress else { return }
    context.render(
      image,
      toBitmap: baseAddress,
      rowBytes: bytesPerRow,
      bounds: extent,
      format: .RGBA8,
      colorSpace: colorSpace
    )
  }

  return (bytes: bitmap, width: width, height: height)
}

private func findTightBoundingBox(
  rgba: [UInt8],
  width: Int,
  height: Int,
  alphaThreshold: UInt8
) -> PixelRect? {
  var minX = width
  var minY = height
  var maxX = -1
  var maxY = -1

  for y in 0..<height {
    let rowOffset = y * width * 4
    for x in 0..<width {
      let alpha = rgba[rowOffset + x * 4 + 3]
      if alpha > alphaThreshold {
        if x < minX { minX = x }
        if x > maxX { maxX = x }
        if y < minY { minY = y }
        if y > maxY { maxY = y }
      }
    }
  }

  guard maxX >= minX, maxY >= minY else { return nil }
  return PixelRect(minX: minX, minY: minY, maxX: maxX, maxY: maxY)
}

private func padAndCrop(
  image: CIImage,
  tightBox: PixelRect,
  padding: Int,
  inputWidth: Int,
  inputHeight: Int
) -> (cropped: CIImage, paddedBox: PixelRect) {
  let minX = max(0, tightBox.minX - padding)
  let minY = max(0, tightBox.minY - padding)
  let maxX = min(inputWidth - 1, tightBox.maxX + padding)
  let maxY = min(inputHeight - 1, tightBox.maxY + padding)
  let paddedBox = PixelRect(minX: minX, minY: minY, maxX: maxX, maxY: maxY)

  // CoreImage uses a bottom-left origin; bitmap scan used top-left origin.
  let ciOriginY = inputHeight - (maxY + 1)
  let cropRect = CGRect(
    x: minX,
    y: ciOriginY,
    width: paddedBox.width,
    height: paddedBox.height
  )

  let cropped = image
    .cropped(to: cropRect)
    .transformed(by: CGAffineTransform(translationX: -cropRect.origin.x, y: -cropRect.origin.y))

  return (cropped: cropped, paddedBox: paddedBox)
}

private func downscaleIfNeeded(
  image: CIImage,
  maxDimension: Int
) throws -> CIImage {
  let extent = image.extent.integral
  let sourceWidth = extent.width
  let sourceHeight = extent.height
  let longestSide = max(sourceWidth, sourceHeight)

  guard longestSide > CGFloat(maxDimension) else {
    return image
  }

  let scale = CGFloat(maxDimension) / longestSide
  let targetWidth = max(1, Int((sourceWidth * scale).rounded()))
  let targetHeight = max(1, Int((sourceHeight * scale).rounded()))

  let lanczos = CIFilter.lanczosScaleTransform()
  lanczos.inputImage = image
  lanczos.scale = Float(scale)
  lanczos.aspectRatio = 1.0

  guard let scaled = lanczos.outputImage else {
    throw CutoutError.filterFailed("lanczosScaleTransform")
  }

  return scaled.cropped(to: CGRect(x: 0, y: 0, width: targetWidth, height: targetHeight))
}

private func measureAlphaMetrics(
  rgba: [UInt8],
  width: Int,
  height: Int,
  alphaThreshold: UInt8
) -> AlphaMetrics {
  var nonTransparent = 0
  var solid = 0
  var softEdge = 0

  for index in stride(from: 3, to: rgba.count, by: 4) {
    let alpha = rgba[index]
    if alpha > alphaThreshold {
      nonTransparent += 1
    }
    if alpha >= 240 {
      solid += 1
    } else if alpha > alphaThreshold {
      softEdge += 1
    }
  }

  let topLeft = rgba[3]
  let topRight = rgba[(width - 1) * 4 + 3]
  let bottomLeft = rgba[((height - 1) * width) * 4 + 3]
  let bottomRight = rgba[((height - 1) * width + (width - 1)) * 4 + 3]

  return AlphaMetrics(
    width: width,
    height: height,
    nonTransparentPixels: nonTransparent,
    solidPixels: solid,
    softEdgePixels: softEdge,
    topLeftAlpha: topLeft,
    topRightAlpha: topRight,
    bottomLeftAlpha: bottomLeft,
    bottomRightAlpha: bottomRight
  )
}

private func writePNG(
  rgba: [UInt8],
  width: Int,
  height: Int,
  colorSpace: CGColorSpace,
  to outputURL: URL
) throws -> Int {
  let bytesPerRow = width * 4
  let data = Data(rgba)
  guard let provider = CGDataProvider(data: data as CFData) else {
    throw CutoutError.imageWriteFailed(outputURL)
  }

  // CIContext.render(..., format: .RGBA8) outputs premultiplied alpha.
  let bitmapInfo = CGBitmapInfo.byteOrder32Big.union(
    CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue)
  )

  guard let cgImage = CGImage(
    width: width,
    height: height,
    bitsPerComponent: 8,
    bitsPerPixel: 32,
    bytesPerRow: bytesPerRow,
    space: colorSpace,
    bitmapInfo: bitmapInfo,
    provider: provider,
    decode: nil,
    shouldInterpolate: true,
    intent: .defaultIntent
  ) else {
    throw CutoutError.imageWriteFailed(outputURL)
  }

  guard let destination = CGImageDestinationCreateWithURL(
    outputURL as CFURL,
    UTType.png.identifier as CFString,
    1,
    nil
  ) else {
    throw CutoutError.destinationCreationFailed(outputURL)
  }

  CGImageDestinationAddImage(destination, cgImage, nil)

  guard CGImageDestinationFinalize(destination) else {
    throw CutoutError.imageWriteFailed(outputURL)
  }

  let attributes = try FileManager.default.attributesOfItem(atPath: outputURL.path)
  return (attributes[.size] as? NSNumber)?.intValue ?? 0
}

private func processSpec(
  _ spec: CutoutSpec,
  config: ProcessingConfig,
  context: CIContext,
  colorSpace: CGColorSpace
) throws -> CutoutReport {
  let inputURL = config.inputDirectory.appendingPathComponent(spec.fileName)
  let outputURL = config.outputDirectory.appendingPathComponent(spec.outputFileName)

  let sourceImage = try loadOrientedCIImage(from: inputURL)
  let inputWidth = Int(sourceImage.extent.integral.width)
  let inputHeight = Int(sourceImage.extent.integral.height)

  let (rawMaskImage, instanceCount) = try generateAllInstancesMask(
    from: inputURL,
    fileName: spec.fileName
  )

  let (maskImage, restoredHoleCount) = try restoreEnclosedForegroundHoles(
    sourceImage: sourceImage,
    maskImage: rawMaskImage,
    context: context,
    colorSpace: colorSpace,
    alphaThreshold: config.alphaThreshold,
    backgroundDistanceThreshold: config.holeBackgroundDistanceThreshold
  )

  let maskedImage = try applySoftMask(foreground: sourceImage, mask: maskImage)
  let fullBitmap = try renderRGBA8Bitmap(
    image: maskedImage,
    context: context,
    colorSpace: colorSpace
  )

  guard let tightBox = findTightBoundingBox(
    rgba: fullBitmap.bytes,
    width: fullBitmap.width,
    height: fullBitmap.height,
    alphaThreshold: config.alphaThreshold
  ) else {
    throw CutoutError.emptyMask(spec.fileName)
  }

  let (cropped, paddedBox) = padAndCrop(
    image: maskedImage,
    tightBox: tightBox,
    padding: config.paddingPixels,
    inputWidth: fullBitmap.width,
    inputHeight: fullBitmap.height
  )

  let scaled = try downscaleIfNeeded(image: cropped, maxDimension: spec.maxDimension)
  let finalBitmap = try renderRGBA8Bitmap(
    image: scaled,
    context: context,
    colorSpace: colorSpace
  )

  let metrics = measureAlphaMetrics(
    rgba: finalBitmap.bytes,
    width: finalBitmap.width,
    height: finalBitmap.height,
    alphaThreshold: config.alphaThreshold
  )

  let corners: [(String, UInt8)] = [
    ("(0,0)", metrics.topLeftAlpha),
    ("(\(metrics.width - 1),0)", metrics.topRightAlpha),
    ("(0,\(metrics.height - 1))", metrics.bottomLeftAlpha),
    ("(\(metrics.width - 1),\(metrics.height - 1))", metrics.bottomRightAlpha),
  ]
  for (label, alpha) in corners where alpha != 0 {
    throw CutoutError.opaqueCorner(file: spec.outputFileName, corner: label, alpha: alpha)
  }

  guard (20.0...85.0).contains(metrics.nonTransparentPercent) else {
    throw CutoutError.coverageOutOfRange(
      file: spec.outputFileName,
      opaquePercent: metrics.nonTransparentPercent
    )
  }

  let outputBytes = try writePNG(
    rgba: finalBitmap.bytes,
    width: finalBitmap.width,
    height: finalBitmap.height,
    colorSpace: colorSpace,
    to: outputURL
  )

  return CutoutReport(
    outputFileName: spec.outputFileName,
    inputWidth: inputWidth,
    inputHeight: inputHeight,
    instanceCount: instanceCount,
    restoredHoleCount: restoredHoleCount,
    cropRect: paddedBox,
    metrics: metrics,
    outputBytes: outputBytes
  )
}

private func parseConfig(arguments: [String]) throws -> ProcessingConfig {
  let scriptURL = URL(fileURLWithPath: arguments[0]).standardizedFileURL
  let dashboardURL = scriptURL.deletingLastPathComponent().deletingLastPathComponent()
  var inputDir = dashboardURL.appendingPathComponent("public/renders", isDirectory: true)
  var outputDir = inputDir.appendingPathComponent("cutouts", isDirectory: true)

  var index = 1
  while index < arguments.count {
    switch arguments[index] {
    case "--input":
      index += 1
      guard index < arguments.count else {
        throw CutoutError.invalidArguments("Expected path after --input")
      }
      inputDir = URL(fileURLWithPath: arguments[index], isDirectory: true)
    case "--output":
      index += 1
      guard index < arguments.count else {
        throw CutoutError.invalidArguments("Expected path after --output")
      }
      outputDir = URL(fileURLWithPath: arguments[index], isDirectory: true)
    case let unknown:
      throw CutoutError.invalidArguments("Unknown flag: \(unknown)")
    }
    index += 1
  }

  return ProcessingConfig(
    inputDirectory: inputDir,
    outputDirectory: outputDir,
    specs: ProcessingConfig.defaultSpecs
  )
}

// MARK: - Entry Point

do {
  let config = try parseConfig(arguments: CommandLine.arguments)
  try FileManager.default.createDirectory(
    at: config.outputDirectory,
    withIntermediateDirectories: true
  )

  guard let sRGB = CGColorSpace(name: CGColorSpace.sRGB) else {
    throw CutoutError.filterFailed("CGColorSpace.sRGB")
  }
  let context = CIContext(options: [
    .workingColorSpace: sRGB,
    .outputColorSpace: sRGB,
    .useSoftwareRenderer: false,
  ])

  print("Input:  \(config.inputDirectory.path)")
  print("Output: \(config.outputDirectory.path)")
  print("Processing \(config.specs.count) renders...\n")

  var reports: [CutoutReport] = []
  reports.reserveCapacity(config.specs.count)

  for spec in config.specs {
    let report = try processSpec(
      spec,
      config: config,
      context: context,
      colorSpace: sRGB
    )
    reports.append(report)

    let line = String(
      format: "%-28s %4dx%-4d -> %3dx%-3d  inst=%d  holes=%d  alpha>12=%5.1f%%  solid=%5.1f%%  soft=%5d  corner=(%d,%d,%d,%d)  %6.1f KB",
      (report.outputFileName as NSString).utf8String ?? "",
      report.inputWidth,
      report.inputHeight,
      report.metrics.width,
      report.metrics.height,
      report.instanceCount,
      report.restoredHoleCount,
      report.metrics.nonTransparentPercent,
      report.metrics.solidPercent,
      report.metrics.softEdgePixels,
      report.metrics.topLeftAlpha,
      report.metrics.topRightAlpha,
      report.metrics.bottomLeftAlpha,
      report.metrics.bottomRightAlpha,
      Double(report.outputBytes) / 1024.0
    )
    print(line)
  }

  let totalKB = Double(reports.reduce(0) { $0 + $1.outputBytes }) / 1024.0
  print(String(format: "\nDone: %d cutouts written (%.1f KB total).", reports.count, totalKB))
} catch {
  writeError("error: \(error)")
  exit(1)
}
