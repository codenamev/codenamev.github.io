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
    { "title" => item.title, "url" => item.link, "date" => item.pubDate.strftime("%F"),
      "summary" => CGI.unescapeHTML(item.description.to_s.gsub(/<[^>]+>/, "")).strip }
  end
rescue StandardError => e
  warn "  posts from #{feed_url} unavailable (#{e.class}); using projects.yml"
  nil
end

unless OFFLINE
  posts = latest_posts(DATA.dig("writing", "feed"))
  DATA["writing"]["posts"] = posts if posts&.any?
end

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

def short_date(iso) = Date.parse(iso.to_s).strftime("%b %-d")

def pretty_date(iso) = Date.parse(iso.to_s).strftime("%B %-d, %Y")


def h(text) = CGI.escapeHTML(text.to_s)

def repo_url(item) = item["url"] || "https://github.com/#{item.fetch("repo")}"

def host(url) = URI(url).host.sub(/\Awww\./, "")

template = ERB.new(File.read(File.join(ROOT, "src/index.html.erb")), trim_mode: "-")
html = template.result_with_hash(data: DATA, year: Time.now.year)
File.write(File.join(ROOT, "public/index.html"), html)
puts "Wrote public/index.html"
