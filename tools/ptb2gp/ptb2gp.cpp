// ptb2gp IN.ptb OUT.gp
//
// Converts a PowerTab (.ptb, PowerTab 1.7) file to Guitar Pro 7 (.gp) using the
// Power Tab Editor format library (https://github.com/powertab/powertabeditor, GPL-3.0).
//
// On top of Power Tab Editor's own GP7 export this:
//  - assigns player N to staff N when the file has no player changes (PowerTab plays
//    them that way; the exporter otherwise writes no notes for those staves), and
//  - gives every bar of the GP7 document its own id. The exporter reuses one Bar for
//    identical bars, which alphaTab can't load ("Cannot read properties of undefined
//    (reading 'beats')").
// On success prints {"title": ..., "artist": ...} as JSON on stdout and exits 0; on failure
// prints the reason to stderr and exits 1.
#include <formats/gp7/document.h>
#include <formats/gp7/from_pt2.h>
#include <formats/powertab_old/powertaboldimporter.h>
#include <score/playerchange.h>
#include <score/score.h>
#include <score/scoreinfo.h>

#include <minizip/zip.h>
#include <pugixml.hpp>

#include <algorithm>
#include <cstdio>
#include <filesystem>
#include <iostream>
#include <set>
#include <stdexcept>
#include <string>
#include <utility>

static void assignDefaultPlayers(Score &score)
{
    const Score &cscore = score;
    for (const System &sys : cscore.getSystems())
        if (!sys.getPlayerChanges().empty())
            return;
    if (score.getSystems().empty() || score.getInstruments().empty())
        return;

    System &first = score.getSystems()[0];
    PlayerChange change(0);
    const int n = std::min((int)score.getPlayers().size(), (int)first.getStaves().size());
    const int lastInstrument = (int)score.getInstruments().size() - 1;
    for (int i = 0; i < n; ++i)
        change.insertActivePlayer(i, ActivePlayer(i, std::min(i, lastInstrument)));
    first.insertPlayerChange(change);
}

template <typename Map>
static int nextId(const Map &m)
{
    int max = -1;
    for (const auto &[id, _] : m)
        max = std::max(max, id);
    return max + 1;
}

static int cloneBar(Gp7::Document &doc, int barId)
{
    Gp7::Bar bar = doc.myBars.at(barId);
    for (int &voiceId : bar.myVoiceIds)
    {
        if (voiceId < 0)
            continue;
        Gp7::Voice voice = doc.myVoices.at(voiceId);
        for (int &beatId : voice.myBeatIds)
        {
            Gp7::Beat beat = doc.myBeats.at(beatId);
            for (int &noteId : beat.myNoteIds)
            {
                const int newNote = nextId(doc.myNotes);
                doc.myNotes.emplace(newNote, doc.myNotes.at(noteId));
                noteId = newNote;
            }
            const int newBeat = nextId(doc.myBeats);
            doc.myBeats.emplace(newBeat, std::move(beat));
            beatId = newBeat;
        }
        const int newVoice = nextId(doc.myVoices);
        doc.myVoices.emplace(newVoice, std::move(voice));
        voiceId = newVoice;
    }
    const int newBar = nextId(doc.myBars);
    doc.myBars.emplace(newBar, std::move(bar));
    return newBar;
}

static void unshareBars(Gp7::Document &doc)
{
    std::set<int> seen;
    for (Gp7::MasterBar &mb : doc.myMasterBars)
        for (int &barId : mb.myBarIds)
        {
            if (barId < 0)
                continue;
            if (seen.count(barId))
                barId = cloneBar(doc, barId);
            seen.insert(barId);
        }
}

static std::string jsonString(const std::string &in)
{
    std::string out = "\"";
    for (unsigned char ch : in)
    {
        if (ch == '"' || ch == '\\')
            out += '\\', out += (char)ch;
        else if (ch < 0x20)
        {
            char buf[8];
            std::snprintf(buf, sizeof buf, "\\u%04x", ch);
            out += buf;
        }
        else
            out += (char)ch;
    }
    return out + "\"";
}

static void printMetadata(const Score &score)
{
    const ScoreInfo &info = score.getScoreInfo();
    std::string title, artist;
    if (info.getScoreType() == ScoreInfo::ScoreType::Lesson)
    {
        title = info.getLessonData().getTitle();
        artist = info.getLessonData().getAuthor();
    }
    else
    {
        title = info.getSongData().getTitle();
        artist = info.getSongData().getArtist();
    }
    std::cout << "{\"title\":" << jsonString(title) << ",\"artist\":" << jsonString(artist) << "}\n";
}

struct XmlZipWriter : pugi::xml_writer
{
    zipFile zip;
    explicit XmlZipWriter(zipFile z) : zip(z) {}
    void write(const void *data, size_t size) override
    {
        zipWriteInFileInZip(zip, data, (unsigned)size);
    }
};

static void writeGp(const std::filesystem::path &out, const Gp7::Document &doc)
{
    zipFile zip = zipOpen64(out.c_str(), 0);
    if (!zip)
        throw std::runtime_error("cannot create " + out.string());

    auto entry = [&](const char *name) {
        if (zipOpenNewFileInZip(zip, name, nullptr, nullptr, 0, nullptr, 0, nullptr, Z_DEFLATED,
                                Z_DEFAULT_COMPRESSION) != ZIP_OK)
            throw std::runtime_error(std::string("cannot write ") + name);
    };

    entry("VERSION");
    const std::string version = "7.0";
    zipWriteInFileInZip(zip, version.data(), (unsigned)version.size());
    zipCloseFileInZip(zip);

    entry("Content/score.gpif");
    pugi::xml_document xml = Gp7::to_xml(doc);
    XmlZipWriter writer(zip);
    xml.save(writer);
    zipCloseFileInZip(zip);

    if (zipClose(zip, nullptr) != ZIP_OK)
        throw std::runtime_error("cannot finish " + out.string());
}

int main(int argc, char **argv)
{
    if (argc != 3)
    {
        std::cerr << "usage: ptb2gp IN.ptb OUT.gp\n";
        return 2;
    }
    try
    {
        Score score;
        PowerTabOldImporter().load(argv[1], score);
        assignDefaultPlayers(score);
        Gp7::Document doc = Gp7::convert(score);
        unshareBars(doc);
        writeGp(argv[2], doc);
        printMetadata(score);
    }
    catch (const std::exception &e)
    {
        std::cerr << e.what() << "\n";
        return 1;
    }
    return 0;
}
