// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "NavicaneMobile",
    platforms: [
        .iOS(.v16)
    ],
    products: [
        .library(name: "NavicaneCore", targets: ["NavicaneCore"])
    ],
    targets: [
        .target(
            name: "NavicaneCore",
            path: "Sources/NavicaneCore"
        ),
        .testTarget(
            name: "NavicaneCoreTests",
            dependencies: ["NavicaneCore"],
            path: "Tests/NavicaneCoreTests"
        )
    ]
)
