"""TC-GAR-02: malicious archives must fail before writing any sibling."""
import stat
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import pytest
from garment.mpfb import setup


@pytest.mark.parametrize("name", ["../x.obj", "..\\x.obj", "/x.obj", "C:/x.obj", "C:\\x.obj", "\\\\server\\x.obj", "folder\\x.obj", "folder/../../x.obj", "folder/a.obj:stream", "folder/NUL.obj", "folder/x. /a.obj"])
def test_archive_raw_names_tc_gar_02(tmp_path, name):
    """Test Case ID: TC-GAR-02. Test actual ZIP names, including Windows separators."""
    path = tmp_path / "bad.zip"
    with ZipFile(path, "w") as archive:
        archive.writestr("valid.mhclo", "verts 0")
        entry = ZipInfo("raw.obj")
        entry.filename = entry.orig_filename = name
        archive.writestr(entry, "bad")
    with ZipFile(path) as archive:
        assert archive.infolist()[1].orig_filename == name
    with pytest.raises(ValueError):
        setup.extract_pack(path, tmp_path / "out")
    assert not (tmp_path / "out").exists()


@pytest.mark.parametrize("kind", [stat.S_IFLNK, stat.S_IFIFO, stat.S_IFCHR, stat.S_IFSOCK])
def test_archive_special_entries_tc_gar_02(tmp_path, kind):
    """Test Case ID: TC-GAR-02. Links and device/FIFO/socket entries are rejected."""
    path = tmp_path / "special.zip"
    with ZipFile(path, "w") as archive:
        archive.writestr("valid.mhclo", "verts 0")
        entry = ZipInfo("special.obj")
        entry.create_system = 3
        entry.external_attr = (kind | 0o777) << 16
        archive.writestr(entry, "target")
    with pytest.raises(ValueError):
        setup.extract_pack(path, tmp_path / "out")
    assert not (tmp_path / "out").exists()


@pytest.mark.parametrize("limit,value", [("MAX_FILES", 1), ("MAX_EXPANDED", 8), ("MAX_FILE_BYTES", 8)])
def test_archive_bomb_limits_tc_gar_02(tmp_path, monkeypatch, limit, value):
    """Test Case ID: TC-GAR-02. File count, total expanded and per-file limits apply before writes and filtering."""
    path = tmp_path / "bomb.zip"
    with ZipFile(path, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr("valid.mhclo", "verts 0")
        archive.writestr("unselected/large.obj", b"0" * 100)
    monkeypatch.setattr(setup, limit, value)
    with pytest.raises(ValueError):
        setup.extract_pack(path, tmp_path / "out", asset_names=["valid"])
    assert not (tmp_path / "out").exists()


def test_archive_valid_posix_path_tc_gar_02(tmp_path):
    """Test Case ID: TC-GAR-02. Legitimate subdirectories and binary textures are preserved."""
    path = tmp_path / "valid.zip"
    with ZipFile(path, "w") as archive:
        archive.writestr("folder/item.mhclo", "verts 0")
        archive.writestr("folder/item.obj", "v 0 0 0")
        archive.writestr("folder/texture.png", b"\x89PNG\x00\xff")
    receipt = setup.extract_pack(path, tmp_path / "out")
    assert len(receipt) == 3
    assert (tmp_path / "out/folder/texture.png").read_bytes() == b"\x89PNG\x00\xff"


def test_archive_parent_link_tc_gar_02(tmp_path, monkeypatch):
    """Test Case ID: TC-GAR-02. Existing linked ancestors are refused before writes, on platforms without symlink creation privileges too."""
    from pathlib import Path
    path = tmp_path / "linked.zip"
    with ZipFile(path, "w") as archive:
        archive.writestr("linked/item.mhclo", "verts 0")
    original = Path.is_symlink
    monkeypatch.setattr(Path, "is_symlink", lambda item: item.name == "linked" or original(item))
    with pytest.raises(ValueError, match="link or reparse"):
        setup.extract_pack(path, tmp_path / "out")
    assert not (tmp_path / "out").exists()


def test_archive_crc_failure_tc_gar_02(tmp_path):
    """Test Case ID: TC-GAR-02. Corrupt allowed content never publishes already validated siblings."""
    from zipfile import BadZipFile
    path = tmp_path / "corrupt.zip"
    with ZipFile(path, "w") as archive:
        archive.writestr("valid.mhclo", "verts 0")
        archive.writestr("later.obj", "unique_mesh_payload")
    path.write_bytes(path.read_bytes().replace(b"unique_mesh_payload", b"broken_mesh_payload"))
    with pytest.raises(BadZipFile):
        setup.extract_pack(path, tmp_path / "out")
    assert not (tmp_path / "out").exists()
