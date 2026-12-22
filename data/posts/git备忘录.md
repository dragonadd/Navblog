---
title: git备忘录
date: 2026-12-22 16:44
category: 阅读
tags: []
summary: git
cover: https://brand.github.com/_next/static/media/logo-03.cc5e5332.png
---

## 新建文件（30 秒）

1. `Win + R` → 输入 `cmd` → 回车
2. 敲这两行：

```bat
mkdir D:\deepseek-work
notepad D:\deepseek-work\git备忘录.md
```

3. 弹出的记事本里，把下面的内容整段粘贴进去
4. `Ctrl + S` 保存。如果提示编码，选 **UTF-8**；万一中文乱码，就是这个原因
5. 关掉记事本。以后双击这个文件就能看

> 文件名用 `.md` 结尾，用记事本打开是纯文本，用 VS Code / Typora 打开会自动排版成表格。想更简单就把后缀改成 `.txt`，内容不用动。

---

## 文件内容（从这里开始复制）

# Git 使用备忘录（通用模板）

先把下面三行替换成你自己的项目信息，后面命令里出现的对应位置同步替换。

| 项目     | 填写              | 示例                                        |
| -------- | ----------------- | ------------------------------------------- |
| 仓库地址 | `_______________` | `https://github.com/alice/demo-project.git` |
| 本地目录 | `_______________` | `D:\code\demo-project`                      |
| 主分支名 | `_______________` | `main`（或 `master`、`test`）               |

> `git clone` 默认拉取仓库的**默认分支**。如果平时干活的分支不是它，clone 后要补一句 `git checkout <分支名>`。

---

## 〇、开工前验环境（只做一次）

`Win + R` → `cmd` → 回车：

```bat
git --version
```

- 有版本号 → 已装好，跳过。
- 提示“不是内部或外部命令” → 去 https://git-scm.com/download/win 下载安装，一路默认下一步。装完**关掉所有 cmd 窗口重新开一个**再验。

配身份（只做一次，不配的话提交作者名会不对）：

```bat
git config --global user.name "你的名字"
git config --global user.email "你的邮箱"
```

---

## 一、第一次：把仓库拉到本地（只做一次）

```bat
mkdir D:\code
D:
cd \code
git clone https://github.com/alice/demo-project.git
cd demo-project
```

三个坑：

1. 父目录里**不要**提前手工建同名文件夹，否则报 `already exists and is not an empty directory`。
2. cmd 里换盘符必须**单独敲 `D:`**，`cd D:\...` 换不了盘。PowerShell 里可以直接 `cd D:\code`。
3. clone 默认拉默认分支，干活的分支不是它的话补一句：

```bat
git checkout test
```

验证：

```bat
dir
git log --oneline -5
```

---

## 二、日常：把最新数据拉下来（pull）

```bat
cd D:\code\demo-project
git status
git pull
```

- `git status` 显示 `nothing to commit, working tree clean`（工作区干净）→ 放心拉。
- 有未提交的改动 → 看第四节。

拉完验证，最上面那条就是刚拉到的提交：

```bat
git log --oneline -5
```

---

## 三、日常：改完推上去（push）

```bat
cd D:\code\demo-project
git status
git diff --stat
git add .
git commit -m "说明你改了啥"
git push
```

- `git push` 不写参数，默认推到当前分支对应的远程分支，最省事。
- 写明确点：`git push origin test`（origin 是远程仓库的默认名字）。

第一次 push 会弹窗登录，**密码栏要填 Personal Access Token，不是 GitHub 登录密码**。生成方式：GitHub → 头像 → Settings → Developer settings → Personal access tokens → 新建一个带 `repo` 权限的 token，复制后当密码粘贴。嫌麻烦可以装 GitHub Desktop。

---

## 四、本地有改动，但又急着拉最新的

`git pull` 遇到本地未提交的改动会直接拒绝。三种处理：

**A. 改动先收起来，拉完再还回去（最安全）**

```bat
git stash
git pull
git stash pop
```

**B. 改动是正经成果，先提交再拉**

```bat
git add .
git commit -m "本地修改"
git pull --no-rebase
```

**C. 改动不要了，直接丢掉**

```bat
git checkout -- .
git clean -fd
```

> `git clean -fd` 会删除未跟踪的新文件，删了找不回，执行前想清楚。

---

## 五、每天开工口诀

```bat
cd D:\code\demo-project
git status
git pull
:: …… 干活、改文件 ……
git status
git add .
git commit -m "改了啥"
git push
```

> 铁律：**动手改文件之前先 pull**，能避免 90% 的冲突。

---

## 六、命令总表

| 命令                                  | 干什么                          | 什么时候用             |
| ------------------------------------- | ------------------------------- | ---------------------- |
| `git --version`                       | 看有没有装 Git                  | 开工前一次             |
| `git config --global user.name/email` | 配作者身份                      | 装机后一次             |
| `git clone <地址>`                    | 从零复制整个仓库                | 只有第一次             |
| `git checkout <分支>`                 | 切换分支                        | clone 后，或要换分支时 |
| `git status`                          | 看本地有哪些改动                | 每次操作前             |
| `git pull`                            | 远程新提交 → 本地（**拉回来**） | 每次要更新时           |
| `git fetch --all`                     | 只下载远程信息，不改本地文件    | 想先看看远程有啥新东西 |
| `git add .`                           | 改动加入暂存区                  | commit 前              |
| `git commit -m "..."`                 | 生成一次提交                    | push 前                |
| `git push`                            | 本地提交 → 远程（**推出去**）   | 改完要上传时           |
| `git log --oneline -5`                | 看最近 5 条提交                 | 验证拉/推结果          |
| `git diff --stat`                     | 看改了哪些文件、几行            | 提交前检查             |
| `git branch -a`                       | 列出所有分支（含远程）          | 不确定有哪些分支时     |
| `git stash` / `git stash pop`         | 临时收起 / 还原本地改动         | pull 被挡住时          |

**最容易记混的三个**：

- `clone` = 第一次整体复制，**一辈子只做一次**
- `push` = 推出去，本地 → 远程
- `pull` = 拉回来，远程 → 本地

---

## 七、报错速查

| 报错                                                         | 意思                       | 解法                                                         |
| ------------------------------------------------------------ | -------------------------- | ------------------------------------------------------------ |
| `destination path already exists and is not an empty directory` | 目标目录已存在且非空       | 换目录，或删掉/改名旧目录                                    |
| `'git' 不是内部或外部命令`                                   | 没装 Git，或装完没重开窗口 | 装完重开 cmd                                                 |
| `Please commit your changes or stash them`                   | 本地改动挡路               | `git stash` 后再 pull                                        |
| `fatal: Need to specify how to reconcile divergent branches` | 新旧 Git 的策略提示        | 改用 `git pull --no-rebase`                                  |
| `CONFLICT (content): Merge conflict in xxx`                  | 同一行两边都改了           | 打开文件删掉 `<<<<<<<` `=======` `>>>>>>>` 标记，保留要的内容，再 `git add .` → `git commit` |
| `Already up to date.` 但网页上有新内容                       | 大概率在错的分支           | `git fetch --all` → `git branch -a` → 切正确分支             |
| push 提示 `Authentication failed`                            | 用了账号密码               | 改用 Personal Access Token                                   |
| `fatal: unable to access ... SSL certificate problem`        | 网络/代理问题              | 检查 VPN、代理设置                                           |
| `fatal: refusing to merge unrelated histories`               | 两边历史没有共同祖先       | 先备份，再 `git pull --allow-unrelated-histories`            |

---

## 八、一句话总结

> **clone 只做一次；以后更新用 pull，上传用 push。改文件前先 pull。**

