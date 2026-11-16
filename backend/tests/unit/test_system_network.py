"""
Unit Test: System Information & Real Hardware Detection
"""
import pytest
from app.core.hardware import hardware_detector

def test_hardware_detector_returns_valid_host_specs():
    info = hardware_detector.get_hardware_info()
    assert info.hostname is not None
    assert info.os_name in ("Windows", "Linux", "Darwin")
    assert info.lan_ip is not None
    assert info.cpu_cores_logical >= 1
    assert info.total_cpu_milli == info.cpu_cores_logical * 1000
    assert info.total_ram_mib > 0
    assert info.available_ram_mib >= 0
    assert isinstance(info.gpus, list)
    assert info.gpu_count == len(info.gpus)
    assert info.is_gpu_available == (info.gpu_count > 0)

def test_hardware_detector_never_fabricates_gpus_when_absent():
    import shutil
    if not shutil.which("nvidia-smi"):
        gpus = hardware_detector.detect_nvidia_gpus()
        assert len(gpus) == 0, "Must not fabricate GPUs when nvidia-smi is absent"

def test_lan_ip_discovery_format():
    lan_ip = hardware_detector.get_lan_ip()
    assert isinstance(lan_ip, str)
    parts = lan_ip.split(".")
    assert len(parts) == 4, f"Expected valid IPv4 string, got {lan_ip}"
    assert all(0 <= int(p) <= 255 for p in parts)
