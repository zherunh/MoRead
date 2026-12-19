import Foundation
import Darwin

/// 极简本地 HTTP 静态文件服务器：只监听 127.0.0.1 随机端口，为 WKWebView 提供
/// http://127.0.0.1:<port>/ 源（保证 IndexedDB / localStorage 可用），内容来自 App 内置 www 目录。
final class LocalServer {
    private let root: URL
    private let rootPath: String
    private var listenFd: Int32 = -1
    private(set) var port: UInt16 = 0
    private let lock = NSLock()

    init(root: URL) {
        self.root = root.standardizedFileURL
        self.rootPath = root.standardizedFileURL.path
    }

    deinit {
        stop()
    }

    func stop() {
        lock.lock()
        let fd = listenFd
        listenFd = -1
        lock.unlock()
        if fd >= 0 { close(fd) }
    }

    func start() -> UInt16 {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        if fd < 0 { return 0 }
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = 0
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        let bindRes = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
        }
        if bindRes != 0 { close(fd); return 0 }
        if listen(fd, 64) != 0 { close(fd); return 0 }
        var out = sockaddr_in()
        var len = socklen_t(MemoryLayout<sockaddr_in>.size)
        _ = withUnsafeMutablePointer(to: &out) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &len) }
        }
        let p = UInt16(bigEndian: out.sin_port)
        lock.lock()
        listenFd = fd
        port = p
        lock.unlock()
        Thread.detachNewThread { [weak self] in self?.acceptLoop() }
        return p
    }

    private func acceptLoop() {
        while true {
            lock.lock()
            let fd = listenFd
            lock.unlock()
            if fd < 0 { break }
            var caddr = sockaddr_in()
            var clen = socklen_t(MemoryLayout<sockaddr_in>.size)
            let cfd = withUnsafeMutablePointer(to: &caddr) { ptr in
                ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { accept(fd, $0, &clen) }
            }
            if cfd < 0 {
                if errno == EINTR { continue }
                break
            }
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                self?.serve(cfd)
            }
        }
    }

    private func serve(_ fd: Int32) {
        defer { close(fd) }
        var tv = timeval(tv_sec: 10, tv_usec: 0)
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
        var buf = [UInt8](repeating: 0, count: 16384)
        var req = Data()
        while req.count < 65536 {
            let n = recv(fd, &buf, buf.count, 0)
            if n <= 0 { break }
            req.append(buf, count: n)
            if let s = String(data: req, encoding: .utf8), s.contains("\r\n\r\n") { break }
            if req.range(of: Data("\r\n\r\n".utf8)) != nil { break }
        }
        guard let text = String(data: req, encoding: .utf8) ?? String(data: req, encoding: .isoLatin1) else { return }
        let firstLine = text.components(separatedBy: "\r\n").first ?? ""
        let parts = firstLine.split(separator: " ")
        guard parts.count >= 2 else { sendResponse(fd, status: "400 Bad Request", mime: "text/plain; charset=utf-8", body: Data("bad request".utf8), headOnly: false); return }
        let method = String(parts[0]).uppercased()
        if method != "GET" && method != "HEAD" {
            sendResponse(fd, status: "405 Method Not Allowed", mime: "text/plain; charset=utf-8", body: Data("method not allowed".utf8), headOnly: false)
            return
        }
        var rawPath = String(parts[1])
        if let q = rawPath.firstIndex(of: "?") { rawPath = String(rawPath[..<q]) }
        if let h = rawPath.firstIndex(of: "#") { rawPath = String(rawPath[..<h]) }
        let decoded = rawPath.removingPercentEncoding ?? rawPath
        var rel = decoded
        while rel.hasPrefix("/") { rel.removeFirst() }
        if rel.isEmpty { rel = "index.html" }
        if rel.contains("..") || rel.contains("\0") {
            sendResponse(fd, status: "404 Not Found", mime: "text/plain; charset=utf-8", body: Data("not found".utf8), headOnly: method == "HEAD")
            return
        }
        let full = root.appendingPathComponent(rel).standardizedFileURL
        if !full.path.hasPrefix(rootPath + "/") && full.path != rootPath {
            sendResponse(fd, status: "404 Not Found", mime: "text/plain; charset=utf-8", body: Data("not found".utf8), headOnly: method == "HEAD")
            return
        }
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: full.path, isDirectory: &isDir), isDir.boolValue {
            let idx = full.appendingPathComponent("index.html")
            if let data = try? Data(contentsOf: idx) {
                sendResponse(fd, status: "200 OK", mime: "text/html; charset=utf-8", body: data, headOnly: method == "HEAD")
            } else {
                sendResponse(fd, status: "404 Not Found", mime: "text/plain; charset=utf-8", body: Data("not found".utf8), headOnly: method == "HEAD")
            }
            return
        }
        if let data = try? Data(contentsOf: full) {
            sendResponse(fd, status: "200 OK", mime: LocalServer.mime(for: full.pathExtension.lowercased()), body: data, headOnly: method == "HEAD")
        } else {
            sendResponse(fd, status: "404 Not Found", mime: "text/plain; charset=utf-8", body: Data("not found".utf8), headOnly: method == "HEAD")
        }
    }

    private func sendResponse(_ fd: Int32, status: String, mime: String, body: Data, headOnly: Bool) {
        var head = "HTTP/1.1 \(status)\r\n"
        head += "Content-Type: \(mime)\r\n"
        head += "Content-Length: \(body.count)\r\n"
        head += "Cache-Control: no-cache\r\n"
        head += "Connection: close\r\n"
        head += "Access-Control-Allow-Origin: *\r\n\r\n"
        var out = Data(head.utf8)
        if !headOnly { out.append(body) }
        out.withUnsafeBytes { raw in
            guard let base = raw.bindMemory(to: UInt8.self).baseAddress else { return }
            var sent = 0
            let total = out.count
            while sent < total {
                let n = send(fd, base + sent, total - sent, 0)
                if n <= 0 { break }
                sent += n
            }
        }
    }

    static func mime(for ext: String) -> String {
        switch ext {
        case "html", "htm": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "gif": return "image/gif"
        case "ico": return "image/x-icon"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "ttf": return "font/ttf"
        case "otf": return "font/otf"
        case "txt", "md": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}