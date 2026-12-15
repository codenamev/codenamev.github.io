#!/usr/bin/env ruby
# frozen_string_literal: true

# Renders public/index.html from src/projects.yml and src/index.html.erb.
#
#   ruby build.rb            # refresh GitHub star counts, then render
#   ruby build.rb --offline  # render with the star counts in projects.yml

require "yaml"
require "erb"
require "json"
require "net/http"
require "cgi"
require "rss"
require "date"
require "digest"
require "fileutils"

ROOT = __dir__
DATA = YAML.safe_load_file(File.join(ROOT, "src/projects.yml"))
OFFLINE = ARGV.include?("--offline")

def github_stars(repo)
  uri = URI("https://api.github.com/repos/#{repo}")
  request = Net::HTTP::Get.new(uri, "Accept" => "application/vnd.github+json", "User-Agent" => "codenamev-site-build")
  token = ENV["GITHUB_TOKEN"]
  request["Authorization"] = "Bearer #{token}" if token
  response = Net::HTTP.start(uri.host, uri.port, use_ssl: true, open_timeout: 5, read_timeout: 5) { |http| http.request(request) }
  return unless response.is_a?(Net::HTTPSuccess)

  JSON.parse(response.body).fetch("stargazers_count")
rescue StandardError => e
  warn "  stars for #{repo} unavailable (#{e.class}); using projects.yml"
  nil
end

unless OFFLINE
  DATA.fetch("open_source").each do |item|
    stars = github_stars(item.fetch("repo"))
    item["stars"] = stars if stars
  end
  DATA["open_source"].sort_by! { |item| -item.fetch("stars", 0).to_i }
end

def latest_posts(feed_url, limit: 3)
  body = Net::HTTP.get_response(URI(feed_url))
  return unless body.is_a?(Net::HTTPSuccess)

  RSS::Parser.parse(body.body, false).items.first(limit).map do |item|
    # Podcast feeds (Buzzsprout) may omit <link>; the audio URL without ".mp3" is the episode page.
    url = item.link || item.enclosure&.url&.sub(/\.mp3\z/, "")
    { "title" => item.title, "url" => url, "date" => item.pubDate.strftime("%F"),
      "summary" => CGI.unescapeHTML(item.description.to_s.gsub(/<[^>]+>/, "")).strip }
  end
rescue StandardError => e
  warn "  posts from #{feed_url} unavailable (#{e.class}); using projects.yml"
  nil
end

unless OFFLINE
  posts = latest_posts(DATA.dig("writing", "feed"), limit: 20)
  DATA["writing"]["posts"] = posts if posts&.any?
end

# Substack posts and articles published elsewhere, newest first. Undated articles lead.
substack = DATA["writing"]["posts"].map { |p| p.merge("publication" => "Substack") }
DATA["writing"]["all"] = (substack + DATA["writing"].fetch("articles", []))
  .sort_by { |a| a["date"] ? a["date"].to_s : "9999" }.reverse

# Each hosted show's newest episode, from its feed; projects.yml keeps the last known one.
unless OFFLINE
  DATA["speaking"]["shows"].each do |show|
    next unless show["feed"]

    episode = latest_posts(show["feed"], limit: 1)&.first
    show["latest"] = episode.slice("title", "url", "date") if episode&.dig("url")
  end
end
DATA["speaking"]["appearances"].sort_by! { |a| a["date"].to_s }.reverse!

# Latest saves from nowreading.dev. Online builds refresh src/reading.json; offline builds read it.
READING_CACHE = File.join(ROOT, "src/reading.json")

def latest_reading(feed_url, limit: 8)
  response = Net::HTTP.get_response(URI(feed_url))
  return unless response.is_a?(Net::HTTPSuccess)

  JSON.parse(response.body).fetch("items").sort_by { |i| i["date_published"].to_s }.reverse.first(limit).map do |item|
    { "title" => item["title"], "url" => item["external_url"] || item["url"],
      "date" => item["date_published"].to_s[0, 10],
      "by" => item.dig("authors", 0, "name"), "source" => item.dig("_meta", "source") }
  end
rescue StandardError => e
  warn "  reading list from #{feed_url} unavailable (#{e.class}); using src/reading.json"
  nil
end

reading = latest_reading(DATA.dig("reading", "feed")) unless OFFLINE
if reading&.any?
  File.write(READING_CACHE, JSON.pretty_generate(reading) + "\n")
else
  reading = File.exist?(READING_CACHE) ? JSON.parse(File.read(READING_CACHE)) : []
end
DATA["reading"]["items"] = reading

# Product and article previews are discovered at build time and served locally. This keeps
# hover and gaze attention private: a visitor never requests an image from the destination.
PREVIEW_DIR = File.join(ROOT, "public/assets/previews")
PREVIEW_MANIFEST = File.join(PREVIEW_DIR, "manifest.json")
FileUtils.mkdir_p(PREVIEW_DIR)
PREVIEWS = File.exist?(PREVIEW_MANIFEST) ? JSON.parse(File.read(PREVIEW_MANIFEST)) : {}

def preview_response(url, redirects: 4)
  uri = URI(url)
  request = Net::HTTP::Get.new(uri, "User-Agent" => "codenamev-site-build", "Accept" => "text/html,image/*;q=0.8")
  response = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout: 8, read_timeout: 12) { |http| http.request(request) }
  if response.is_a?(Net::HTTPRedirection) && redirects.positive?
    return preview_response(URI.join(uri, response.fetch("location")).to_s, redirects: redirects - 1)
  end
  response
end

def cache_preview(page_url, image_uri, allow_gif: true)
  image = preview_response(image_uri)
  return unless image.is_a?(Net::HTTPSuccess) && image.body.bytesize.between?(1, 5_000_000)

  type = image["content-type"].to_s.split(";").first
  ext = { "image/jpeg" => ".jpg", "image/png" => ".png", "image/webp" => ".webp", "image/gif" => ".gif" }[type]
  return unless ext && (allow_gif || ext != ".gif")

  name = "#{Digest::SHA256.hexdigest(page_url)[0, 20]}#{ext}"
  File.binwrite(File.join(PREVIEW_DIR, name), image.body)
  "/assets/previews/#{name}"
end

# The first <meta> content among names (name= or property=), in document order.
def meta_content(html, names)
  html.scan(/<meta\b[^>]*>/i).filter_map do |tag|
    attrs = tag.scan(/([:\w-]+)\s*=\s*(["'])(.*?)\2/m).to_h { |name, _, value| [name.downcase, CGI.unescapeHTML(value)] }
    attrs["content"] if names.include?(attrs["property"] || attrs["name"])
  end.first
end

def discover_preview(page_url)
  page = preview_response(page_url)
  return unless page.is_a?(Net::HTTPSuccess) && page.body.bytesize < 3_000_000

  image_url = meta_content(page.body, %w[og:image og:image:url twitter:image twitter:image:src])
  cache_preview(page_url, URI.join(page_url, image_url).to_s) if image_url
rescue StandardError => e
  warn "  preview for #{page_url} unavailable (#{e.class})"
  nil
end

def screenshot_preview(page_url)
  encoded = CGI.escape(page_url).gsub("+", "%20")
  url = "https://s.wordpress.com/mshots/v1/#{encoded}?w=1200"
  4.times do |attempt|
    preview = cache_preview(page_url, url, allow_gif: false)
    return preview if preview
    sleep 3 if attempt < 3
  end
  nil
rescue StandardError => e
  warn "  screenshot for #{page_url} unavailable (#{e.class})"
  nil
end

DATA["products"].each do |item|
  url = item["url"]
  cached = PREVIEWS[url]
  cached = nil unless cached && File.exist?(File.join(ROOT, "public", cached.delete_prefix("/")))
  cached = nil if cached&.end_with?(".gif") # mShots uses a GIF while a real screenshot is pending
  item["preview"] = cached || ((discover_preview(url) || screenshot_preview(url)) unless OFFLINE)
  PREVIEWS[url] = item["preview"] if item["preview"]
end
DATA.dig("writing", "all").each do |item|
  url = item["url"]
  cached = PREVIEWS[url]
  cached = nil unless cached && File.exist?(File.join(ROOT, "public", cached.delete_prefix("/")))
  item["preview"] = cached || (discover_preview(url) unless OFFLINE)
  PREVIEWS[url] = item["preview"] if item["preview"]
end
File.write(PREVIEW_MANIFEST, JSON.pretty_generate(PREVIEWS) + "\n")

def short_date(iso) = Date.parse(iso.to_s).strftime("%b %-d")

def pretty_date(iso) = iso ? Date.parse(iso.to_s).strftime("%B %-d, %Y") : ""


def h(text) = CGI.escapeHTML(text.to_s)

def repo_url(item) = item["url"] || "https://github.com/#{item.fetch("repo")}"

def host(url) = URI(url).host.sub(/\Awww\./, "")

# schema.org data: who this is, what they make, where else they are.
def json_ld
  site, person = DATA.fetch("site"), DATA.fetch("person")
  me = {
    "@type" => "Person",
    "@id" => "#{site["url"]}#person",
    "name" => person["name"],
    "alternateName" => "codenamev",
    "url" => site["url"],
    "image" => "#{site["url"]}assets/logo-mark.svg",
    "description" => person["line"],
    "sameAs" => site["same_as"],
    "knowsAbout" => ["Ruby", "Ruby on Rails", "Artificial intelligence", "Large language models", "AI agents"],
    "founder" => DATA["ventures"].map { |v| { "@type" => "Organization", "name" => v["name"], "url" => v["url"] } },
  }
  graph = [
    { "@type" => "WebSite", "@id" => "#{site["url"]}#website", "url" => site["url"], "name" => "codenamev",
      "description" => site["description"], "publisher" => { "@id" => me["@id"] } },
    { "@type" => "ProfilePage", "@id" => "#{site["url"]}#page", "url" => site["url"], "name" => site["title"],
      "mainEntity" => { "@id" => me["@id"] }, "dateModified" => Date.today.iso8601 },
    me,
    *DATA["products"].map { |p|
      { "@type" => "SoftwareApplication", "name" => p["name"], "url" => p["url"], "description" => p["summary"],
        "applicationCategory" => "DeveloperApplication", "author" => { "@id" => me["@id"] } }
    },
  ]
  # Escape "</" so the JSON cannot close the <script> tag.
  JSON.generate({ "@context" => "https://schema.org", "@graph" => graph }).gsub("</", "<\/")
end

def render_post(post)
  meta = [pretty_date(post["date"]), post["publication"]].reject { |s| s.to_s.empty? }.join(", ")
  summary = post["summary"].to_s.empty? ? "" : %(\n      <span class="post-summary">#{h post["summary"]}</span>)
  <<~HTML.strip
    <li>
      <a class="post" href="#{h post["url"]}">
        #{post["preview"] ? %(<span class="link-preview" aria-hidden="true"><img data-src="#{h post["preview"]}" alt=""></span>) : ""}
        <span class="post-meta">#{post["date"] ? %(<time datetime="#{h post["date"]}">) : ""}#{h meta}#{post["date"] ? "</time>" : ""}</span>
        <span class="post-title">#{h post["title"]}</span>#{summary}
      </a>
    </li>
  HTML
end

def render_appearance(item)
  kind = item["kind"] == "talk" ? "Talk" : "Podcast"
  <<~HTML.strip
    <li>
      <a class="post" href="#{h item["url"]}">
        <span class="post-meta"><span class="appearance-kind">#{kind}</span> <time datetime="#{h item["date"]}">#{h [pretty_date(item["date"]), item["event"]].compact.join(", ")}</time></span>
        <span class="post-title">#{h item["title"]}</span>
      </a>
    </li>
  HTML
end

template = ERB.new(File.read(File.join(ROOT, "src/index.html.erb")), trim_mode: "-")
html = template.result_with_hash(data: DATA, year: Time.now.year)
File.write(File.join(ROOT, "public/index.html"), html)
puts "Wrote public/index.html"

# The hire-me page: a short reverse job posting, from src/hire-me.yml.
HIRE_ME = YAML.safe_load_file(File.join(ROOT, "src/hire-me.yml"))
hire_me_html = ERB.new(File.read(File.join(ROOT, "src/hire-me.html.erb")), trim_mode: "-")
  .result_with_hash(hire: HIRE_ME, site: DATA.fetch("site"), person: DATA.fetch("person"), speaking: DATA.fetch("speaking"), year: Time.now.year)
FileUtils.mkdir_p(File.join(ROOT, "public", HIRE_ME.dig("page", "path")))
File.write(File.join(ROOT, "public", HIRE_ME.dig("page", "path"), "index.html"), hire_me_html)
puts "Wrote public/#{HIRE_ME.dig("page", "path")}index.html"

# Destination text for the observer. Browsers can't read other sites (CORS), so the build reads each
# linked page once and serves its text as a static file; the visitor's browser summarizes and voices it
# on-device. A page that can't be read keeps its last good copy.
PAGES_FILE = File.join(ROOT, "public/assets/eyes/pages.json")

def page_text(url)
  page = preview_response(url)
  return unless page.is_a?(Net::HTTPSuccess) && page["content-type"].to_s.include?("html") && page.body.bytesize < 3_000_000

  html = page.body.dup.force_encoding(Encoding::UTF_8).scrub
  squish = ->(text) { CGI.unescapeHTML(text.to_s.gsub(/<[^>]+>/, " ")).gsub(/[[:space:]]+/, " ").strip }
  body = html[%r{<article\b.*?</article>}im] || html[%r{<main\b.*?</main>}im] || html[%r{<body\b.*</body>}im] || html
  body = body.gsub(%r{<(script|style|noscript|svg|nav|header|footer|form|template)\b.*?</\1>}im, " ")
  { "title" => squish.(html[%r{<title[^>]*>(.*?)</title>}im, 1]),
    "description" => squish.(meta_content(html, %w[description og:description twitter:description])),
    "text" => squish.(body)[0, 4000] }
rescue StandardError => e
  warn "  page text for #{url} unavailable (#{e.class})"
  nil
end

pages = File.exist?(PAGES_FILE) ? JSON.parse(File.read(PAGES_FILE)) : {}
links = html.scan(/<a\b[^>]*?\bhref="(https?:[^"]+)"/).flatten.map { |href| CGI.unescapeHTML(href) }.uniq
unless OFFLINE
  links.each_slice(8) do |batch|
    batch.map { |url| Thread.new { [url, page_text(url)] } }.map(&:value).each { |url, text| pages[url] = text if text }
  end
end
File.write(PAGES_FILE, JSON.pretty_generate(pages.slice(*links)) + "\n")
puts "Wrote public/assets/eyes/pages.json (#{pages.slice(*links).size} of #{links.size} links)"

site_url = DATA.dig("site", "url")
File.write(File.join(ROOT, "public/sitemap.xml"), <<~XML)
  <?xml version="1.0" encoding="UTF-8"?>
  <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url>
      <loc>#{site_url}</loc>
      <lastmod>#{Date.today.iso8601}</lastmod>
      <changefreq>daily</changefreq>
    </url>
    <url>
      <loc>#{site_url}#{HIRE_ME.dig("page", "path")}</loc>
      <lastmod>#{Date.today.iso8601}</lastmod>
    </url>
  </urlset>
XML
File.write(File.join(ROOT, "public/robots.txt"), <<~TXT)
  User-agent: *
  Allow: /

  Sitemap: #{site_url}sitemap.xml
TXT
puts "Wrote public/sitemap.xml and public/robots.txt"
