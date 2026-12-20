import AppKit
import ScreenCaptureKit
import CoreGraphics
import ImageIO
import Foundation
import Vision

@main struct Hall {
 static func main() async throws {
  _ = NSApplication.shared
  guard CGPreflightScreenCaptureAccess() else {exit(2)}
  let list = try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:false)
  let choices=list.windows.filter{$0.owningApplication?.bundleIdentifier == "com.macrovideo.a380pro" && $0.windowLayer==0 && $0.frame.width>280 && $0.frame.height>550}
  guard choices.count==1,let w=choices.first else {exit(3)}
  let filter=SCContentFilter(desktopIndependentWindow:w)
  let config=SCStreamConfiguration()
  config.width=960
  config.height=Int(960*w.frame.height/w.frame.width)
  config.showsCursor=false
  config.ignoreShadowsSingleWindow=true
  config.capturesAudio=false
  guard abs(config.height-1325)<8 else {exit(3)}
  let limit=Int(CommandLine.arguments.last ?? "") ?? 0
  var count=0
  while limit==0 || count<limit {
   let start=Date()
   let image=try await SCScreenshotManager.captureImage(contentFilter:filter,configuration:config)
   try autoreleasepool {
    let req=VNRecognizeTextRequest()
    req.recognitionLevel = .fast
    req.usesLanguageCorrection=false
    try VNImageRequestHandler(cgImage:image).perform([req])
    guard (req.results ?? []).contains(where:{$0.boundingBox.minY>0.90 && $0.topCandidates(1).first?.string.lowercased().contains("hall")==true}),
          let crop=image.cropping(to:CGRect(x:0,y:140,width:960,height:534)) else {exit(4)}
    let data=NSMutableData()
    guard let dst=CGImageDestinationCreateWithData(data,"public.jpeg" as CFString,1,nil) else {exit(5)}
    CGImageDestinationAddImage(dst,crop,[kCGImageDestinationLossyCompressionQuality:0.83] as CFDictionary)
    guard CGImageDestinationFinalize(dst) else {exit(6)}
    var size=UInt32(data.length).bigEndian
    FileHandle.standardOutput.write(Data(bytes:&size,count:4))
    FileHandle.standardOutput.write(data as Data)
   }
   count+=1
   try await Task.sleep(nanoseconds:UInt64(max(0,0.09-Date().timeIntervalSince(start))*1e9))
  }
 }
}
