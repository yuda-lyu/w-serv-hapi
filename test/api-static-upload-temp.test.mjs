import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { pathToFileURL } from 'url'
import { runServ, httpReq } from './tools/api-serv.mjs'
import { useTempFolder, removeTempFolder } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證自建之靜態路由不提供上傳暫存夾
 *
 * 規格來源: WServHapiServer之JSDoc與規則帳本R25
 * - opt.pathUploadTemp「該夾本身與其內之任何項目不經本套件之靜態路由提供(見opt.useInert)，回應與檔案不存在者相同，不論該夾是否在pathStaticFiles之內或經連結到達；其他靜態檔不受影響」
 * - R25「以w-conver-hapi之預設./uploadTemp判定…給了而無效者上傳停用而沒有暫存夾，恆為不在內」「途中有連結、另一磁碟區或某層狀態讀不到者無從判定，視為在內」
 *
 * 「相同」以狀態碼、本體與全部標頭(date除外)比對; 各案並附其他靜態檔照常提供之對照
 */
describe('api-static-upload-temp', function() {

    let port = portOf('api-static-upload-temp')
    let bWin = process.platform === 'win32'

    //資料夾配置: web為靜態夾, up為其內之暫存夾, apart為其外之資料夾
    let fdRoot = null
    let web = null
    let up = null
    let apart = null
    let links = []

    //link, 建立目錄連結並記下, 供刪除前先拆
    let link = (target, p) => {
        fs.symlinkSync(target, p, 'junction')
        links.push(p)
    }

    //write, 寫檔並建立其上層資料夾
    let write = (p, c) => {
        fs.mkdirSync(path.dirname(p), { recursive: true })
        fs.writeFileSync(p, c)
    }

    //clean, 先拆連結才遞迴刪除
    let clean = () => {
        for (let p of links) {
            fs.rmdirSync(p)
        }
        links = []
        removeTempFolder(fdRoot)
    }

    before(function() {
        fdRoot = path.resolve(useTempFolder('static-upload-temp'))
        web = path.join(fdRoot, 'web')
        up = path.join(web, 'Up Temp')
        apart = path.join(fdRoot, 'apart')
        write(path.join(web, 'index.html'), 'index')
        write(path.join(web, 'sub', 'a b.txt'), 'plain')
        write(path.join(web, 'Up Temp2', 'b.txt'), 'other')
        write(path.join(web, 'idx', 'c.txt'), 'c')
        write(path.join(up, 'abc'), 'content')
        write(path.join(up, 'index.html'), 'content-index')
        write(path.join(up, 'sub', 'x.txt'), 'content-sub')
        write(path.join(apart, 'y.txt'), 'content-apart')
        write(path.join(apart, 'sub2', 'z.txt'), 'content-apart-sub')
        write(path.join(fdRoot, 'free', 'f.txt'), 'free')
        link(up, path.join(web, 'lk'))
        link(path.join(up, 'sub'), path.join(web, 'lksub'))
        link(apart, path.join(web, 'lkApart'))
        link(path.join(apart, 'sub2'), path.join(web, 'sub', 'lkApartSub'))
        link(path.join(fdRoot, 'free'), path.join(web, 'lkFree'))
    })

    after(function() {
        clean()
    })

    //get, 取一個網址之回應, 去除隨時間而異之標頭
    let get = async (p, method = 'GET') => {
        let { status, headers, body } = await httpReq(port, { method, path: p })
        delete headers.date
        return { status, headers, body }
    }

    //run, 以給定之設定起伺服器並執行fun, 回傳其結果與error事件
    let run = async (name, opt, fun) => {
        let r = await runServ(`static-upload-temp-${name}`, port, { useInert: true, pathStaticFiles: web, ...opt }, fun)
        assert.equal(r.err, null)
        return { out: r.out, events: r.events }
    }

    //diffs, 回傳與不存在之檔案回應不同之網址(GET與HEAD)
    let diffs = async (ps) => {
        let miss = { GET: await get('/nofile'), HEAD: await get('/nofile', 'HEAD') }
        assert.equal(miss.GET.status, 404)
        let rs = []
        for (let p of ps) {
            for (let method of ['GET', 'HEAD']) {
                let r = await get(p, method)
                if (JSON.stringify(r) !== JSON.stringify(miss[method])) {
                    rs.push([method, p, r.status])
                }
            }
        }
        return rs
    }

    //plains, 暫存夾之外之靜態檔與資料夾; 其回應不因pathUploadTemp而異
    let plains = ['/', '/index.html', '/sub/a%20b.txt', '/Up%20Temp2/b.txt', '/idx/c.txt', '/idx', '/idx/', '/sub', '/sub/', '/lkFree/f.txt', '/nofile', '/no/file', '/.hidden', '/a%00b', '/sub/a%2520b.txt', `/${'n'.repeat(300)}`, '/index.html/', '/idx/c.txt/']

    //plainsOf, 依序取各網址之回應
    let plainsOf = async () => {
        let rs = []
        for (let p of plains) {
            rs.push([p, await get(p)])
        }
        return rs
    }

    it('暫存夾在靜態夾之內: 該夾本身、其內之檔案與資料夾、經連結者, 回應皆與不存在之檔案相同', async function() {
        let ps = [
            '/Up%20Temp/abc',
            '/Up%20Temp/sub/x.txt',
            '/Up%20Temp',
            '/Up%20Temp/',
            '/Up%20Temp/index.html',
            '/Up%20Temp/sub',
            '/Up%20Temp/sub/',
            '/Up%20Temp/nofile',
            '/%55p%20Temp/%61bc',
            '/sub/../Up%20Temp/abc',
            '/lk/abc',
            '/lk',
            '/lk/',
            '/lksub/x.txt',
            '/lksub',
            '/lksub/',
        ]
        if (bWin) { //名稱不分大小寫
            ps.push('/up%20temp/ABC', '/LK/abc')
        }
        let r = await run('inside', { pathUploadTemp: up }, () => diffs(ps))
        assert.deepEqual([r.out, r.events], [[], []])
    })

    it('對照: 暫存夾在他處者, 同一資料夾與連結之內容照常提供', async function() {
        let r = await run('apart', { pathUploadTemp: path.join(fdRoot, 'elsewhere') }, async () => {
            let rs = []
            for (let p of ['/Up%20Temp/abc', '/Up%20Temp/', '/lk/abc', '/lksub/x.txt', '/lkApart/y.txt', '/sub/lkApartSub/z.txt']) {
                let { status, body } = await get(p)
                rs.push([status, body])
            }
            return rs
        })
        assert.deepEqual([r.out, r.events], [[[200, 'content'], [200, 'content-index'], [200, 'content'], [200, 'content-sub'], [200, 'content-apart'], [200, 'content-apart-sub']], []])
    })

    it('暫存夾在靜態夾之外而靜態夾內有連結指向它或其下層: 連結本身與其下之項目皆與不存在者相同', async function() {
        let r = await run('link', { pathUploadTemp: apart }, () => diffs(['/lkApart', '/lkApart/', '/lkApart/y.txt', '/lkApart/sub2/z.txt', '/sub/lkApartSub', '/sub/lkApartSub/', '/sub/lkApartSub/z.txt']))
        assert.deepEqual([r.out, r.events], [[], []])
    })

    it('其他靜態檔照常: 索引頁、轉址、無索引頁之資料夾、不存在者、無效之名稱, 各回應與暫存夾在他處時逐項相同', async function() {
        let a = await run('plain-inside', { pathUploadTemp: up }, plainsOf)
        let b = await run('plain-elsewhere', { pathUploadTemp: path.join(fdRoot, 'elsewhere') }, plainsOf)
        let off = await run('plain-off', { pathUploadTemp: '' }, plainsOf) //上傳停用者不判定, 即為inert自身之回應
        assert.deepEqual(a.out, off.out)
        assert.deepEqual(b.out, off.out)
        let kp = Object.fromEntries(off.out.map(([p, v]) => [p, [v.status, v.headers.location || v.body]]))
        assert.deepEqual([kp['/'], kp['/sub/a%20b.txt'], kp['/Up%20Temp2/b.txt'], kp['/idx'], kp['/idx/'][0], kp['/lkFree/f.txt']], [[200, 'index'], [200, 'plain'], [200, 'other'], [302, '/idx/'], 403, [200, 'free']])
    })

    it('資料夾之網址由其索引頁回應, 故索引頁為暫存夾者亦與不存在者相同(根網址與下層資料夾); 同一資料夾之其他檔不受影響', async function() {
        let fd = path.join(fdRoot, 'web2')
        write(path.join(fd, 'd.txt'), 'd')
        write(path.join(fd, 'idx2', 'e.txt'), 'e')
        for (let [name, fdTemp, p, pOther, body] of [['root', path.join(fd, 'index.html'), '/', '/d.txt', 'd'], ['sub', path.join(fd, 'idx2', 'index.html'), '/idx2/', '/idx2/e.txt', 'e']]) {
            let r = await run(`index-${name}`, { pathStaticFiles: fd, pathUploadTemp: fdTemp }, async () => {
                return [await diffs([p, `${p}index.html`, `${p}index.html/`]), (await get(pOther)).body]
            })
            assert.deepEqual([r.out, r.events], [[[], body], []], name)
        }
    })

    it('暫存夾等於靜態夾, 或靜態夾在暫存夾之內: 照常啟動, 根網址與各檔皆與不存在者相同', async function() {
        let r1 = await run('same', { pathStaticFiles: up, pathUploadTemp: up }, () => diffs(['/', '/abc', '/index.html', '/sub/x.txt', '/sub/']))
        let r2 = await run('below', { pathStaticFiles: path.join(up, 'sub'), pathUploadTemp: up }, () => diffs(['/', '/x.txt']))
        assert.deepEqual([r1.out, r1.events, r2.out, r2.events], [[], [], [], []])
    })

    it('pathUploadTemp有給而無效(上傳停用)者不判定: 靜態檔全部照常提供, 停用之告知恰一則', async function() {
        for (let v of ['', '   ', 123]) {
            let r = await run('off', { pathUploadTemp: v }, async () => {
                return [(await get('/Up%20Temp/abc')).body, (await get('/')).body]
            })
            assert.deepEqual([r.out, r.events.length], [['content', 'index'], 1], String(v))
        }
    })

    it('使用端之onPreResponse看到者與不存在之檔案相同(皆為404之Boom)', async function() {
        let r = await runServ('static-upload-temp-ext', port, { useInert: true, pathStaticFiles: web, pathUploadTemp: up }, async () => {
            let rs = [await get('/Up%20Temp/abc'), await get('/nofile')]
            return rs.map(({ status, body }) => [status, body])
        }, {
            early: async ({ wsrv }) => {
                let server = await wsrv.getServer()
                server.ext('onPreResponse', (req, h) => {
                    let { response } = req
                    return response.isBoom ? h.response(`seen ${response.output.statusCode} ${response.message}`).code(418) : h.continue
                })
            },
        })
        assert.deepEqual([r.err, r.out], [null, [[418, 'seen 404 Not Found'], [418, 'seen 404 Not Found']]])
    })

    describe('實際位置或狀態取不到者', function() {

        //inject, 使取某些名稱之實際位置時拋出占用之錯誤; 回傳計數與還原函數
        let inject = (key, isHit) => {
            let owner = key === 'native' ? fs.realpathSync : fs
            let org = owner[key]
            let r = { n: 0 }
            owner[key] = (p, ...args) => {
                if (isHit(path.resolve(String(p)))) {
                    r.n += 1
                    throw Object.assign(new Error('EBUSY: injected'), { code: 'EBUSY' })
                }
                return org(p, ...args)
            }
            r.restore = () => {
                owner[key] = org
            }
            return r
        }

        //realOf, 於取不到實際位置之期間取各網址之狀態碼與本體
        let during = async (inj, ps) => {
            try {
                let rs = []
                for (let p of ps) {
                    let { status, body } = await get(p)
                    rs.push(status === 200 ? body : status)
                }
                return rs
            }
            finally {
                inj.restore()
            }
        }

        it('途中沒有連結者以路徑判定: 暫存夾內之檔仍不提供, 其他檔照常; 途中有連結者一律不提供, 恢復後照常', async function() {
            let names = ['abc', 'a b.txt', 'f.txt']
            let r = await run('busy', { pathUploadTemp: up }, async () => {
                let inj = inject('native', (p) => names.includes(path.basename(p)))
                let rs = await during(inj, ['/Up%20Temp/abc', '/lk/abc', '/sub/a%20b.txt', '/lkFree/f.txt'])
                return [inj.n >= 4, rs, (await get('/lkFree/f.txt')).body]
            })
            assert.deepEqual([r.out, r.events], [[true, [404, 404, 'plain', 404], 'free'], []])
        })

        it('暫存夾之實際位置取不到: 途中沒有連結之其他檔照常, 暫存夾內之檔仍不提供', async function() {
            let r = await run('busy-temp', { pathUploadTemp: up }, async () => {
                let inj = inject('native', (p) => p === up)
                let rs = await during(inj, ['/Up%20Temp/nofile', '/Up%20Temp', '/sub/a%20b.txt', '/'])
                return [inj.n >= 4, rs]
            })
            assert.deepEqual([r.out, r.events], [[true, [404, 404, 'plain', 'index']], []])
        })

        it('暫存夾之實際位置與檔案識別皆取不到: 仍以路徑判定, 該夾本身與其內之檔不提供, 其他檔照常', async function() {
            let r = await run('busy-temp-stat', { pathUploadTemp: up }, async () => {
                let i1 = inject('native', (p) => p === up)
                let i2 = inject('statSync', (p) => p === up)
                try {
                    return [await during(i1, ['/Up%20Temp', '/Up%20Temp/abc', '/sub/a%20b.txt']), i1.n > 0, i2.n > 0]
                }
                finally {
                    i2.restore()
                }
            })
            assert.deepEqual([r.out, r.events], [[[404, 404, 'plain'], true, true], []])
        })

        it('暫存夾以連結給定而檔案之實際位置取不到: 以檔案識別判定, 暫存夾內之檔仍不提供, 其他檔照常', async function() {
            let r = await run('busy-link', { pathUploadTemp: path.join(web, 'lk') }, async () => {
                let inj = inject('native', (p) => ['abc', 'a b.txt'].includes(path.basename(p)))
                let rs = await during(inj, ['/Up%20Temp/abc', '/sub/a%20b.txt'])
                return [inj.n >= 2, rs]
            })
            assert.deepEqual([r.out, r.events], [[true, [404, 'plain']], []])
        })

        it('判定過程拋錯: 視為在內, 恢復後照常', async function() {
            let r = await run('busy-throw', { pathUploadTemp: up }, async () => {
                let org = path.relative
                let n = 0
                path.relative = () => {
                    n += 1
                    throw new Error('injected')
                }
                let restore = () => {
                    path.relative = org
                }
                let rs = await during({ restore }, ['/sub/a%20b.txt', '/Up%20Temp/abc'])
                return [n > 0, rs, (await get('/sub/a%20b.txt')).body]
            })
            assert.deepEqual([r.out, r.events], [[true, [404, 404], 'plain'], []])
        })

        it('執行環境沒有process.getBuiltinModule(較舊之Node): 判定相同, 其他靜態檔照常提供', async function() {
            let org = Object.getOwnPropertyDescriptor(process, 'getBuiltinModule')
            let r = await run('busy-old-node', { pathUploadTemp: up }, async () => {
                Object.defineProperty(process, 'getBuiltinModule', { value: undefined, configurable: true })
                let inj = inject('native', (p) => ['x.txt', 'a b.txt'].includes(path.basename(p)))
                try {
                    return await during(inj, ['/', '/Up%20Temp/abc', '/idx/c.txt', '/sub/a%20b.txt', '/Up%20Temp/sub/x.txt'])
                }
                finally {
                    Object.defineProperty(process, 'getBuiltinModule', org)
                }
            })
            assert.deepEqual([r.out, r.events], [['index', 404, 'c', 'plain', 404], []])
        })

        it('實際位置與途中某層之狀態皆取不到: 視為在內', async function() {
            let r = await run('busy-state', { pathUploadTemp: up }, async () => {
                let i1 = inject('native', (p) => path.basename(p) === 'c.txt')
                let i2 = inject('lstatSync', (p) => p === path.join(web, 'idx'))
                try {
                    return [await during(i1, ['/idx/c.txt']), i1.n > 0, i2.n > 0]
                }
                finally {
                    i2.restore()
                }
            })
            assert.deepEqual([r.out, r.events], [[[404], true, true], []])
        })

        it('實際位置取不到而途中某層位於另一磁碟區(掛載於資料夾者): 無從以路徑判定, 視為在內; 同在一磁碟區者照常', async function() {
            let r = await run('busy-dev', { pathUploadTemp: up }, async () => {
                let i1 = inject('native', (p) => ['c.txt', 'a b.txt'].includes(path.basename(p)))
                let org = fs.lstatSync
                fs.lstatSync = (p, ...args) => {
                    let st = org(p, ...args)
                    return path.resolve(String(p)) === path.join(web, 'idx') ? Object.assign(Object.create(st), { dev: st.dev + 1, isSymbolicLink: () => false }) : st
                }
                try {
                    return await during(i1, ['/idx/c.txt', '/sub/a%20b.txt'])
                }
                finally {
                    fs.lstatSync = org
                }
            })
            assert.deepEqual([r.out, r.events], [[404, 'plain'], []])
        })

    })

    it('未給pathUploadTemp(undefined或null)者以其預設判定: 工作目錄為靜態夾時, 預設之暫存夾不提供而其他檔照常; 給了而只含空白者(上傳停用)不判定, 同名之資料夾照常提供(子行程)', async function() {
        let blank = String.fromCharCode(0x3000) //全形空白, 為可用之資料夾名
        let fd = path.join(fdRoot, 'cwd')
        write(path.join(fd, 'a.txt'), 'a')
        write(path.join(fd, 'uploadTemp', 'u.txt'), 'u')
        write(path.join(fd, blank, 'v.txt'), 'v')
        let fp = path.join(fdRoot, 'child.mjs')
        fs.writeFileSync(fp, `
import http from 'http'
let { default: WServHapiServer } = await import(${JSON.stringify(pathToFileURL(path.resolve('./src/WServHapiServer.mjs')).href)})
let get = (p) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: ${port}, path: p, agent: false }, (res) => {
        let c = ''
        res.on('data', (d) => {
            c += d
        })
        res.on('end', () => resolve([res.statusCode, c]))
    }).on('error', reject)
})
let rs = []
for (let opt of [{}, { pathUploadTemp: null }, { pathUploadTemp: ${JSON.stringify(blank)} }]) {
    let n = 0
    let wsrv = new WServHapiServer({ port: ${port}, useShowLog: false, pathStaticFiles: '.', verifyConn: () => true, getUserIdByToken: () => '', ...opt })
    wsrv.on('error', () => {
        n += 1
    })
    await wsrv.ready()
    rs.push([await get('/a.txt'), JSON.stringify(await get('/uploadTemp/u.txt')) === JSON.stringify(await get('/nofile')), await get('/${encodeURIComponent(blank)}/v.txt'), n])
    await wsrv.stop()
}
console.log(JSON.stringify(rs))
`)
        let r = await new Promise((resolve) => {
            let cp = spawn(process.execPath, [fp], { cwd: fd, windowsHide: true })
            let out = ''
            let err = ''
            cp.stdout.on('data', (d) => {
                out += d
            })
            cp.stderr.on('data', (d) => {
                err += d
            })
            let t = setTimeout(() => cp.kill(), 60000)
            cp.on('close', (code) => {
                clearTimeout(t)
                resolve({ code, out, err })
            })
        })
        assert.deepEqual([r.code, r.out.trim(), r.err], [0, JSON.stringify([
            [[200, 'a'], true, [200, 'v'], 0],
            [[200, 'a'], true, [200, 'v'], 0],
            [[200, 'a'], false, [200, 'v'], 1], //停用之告知一則
        ]), ''])
    })

})
