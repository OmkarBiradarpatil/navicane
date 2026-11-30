package com.navicane.mobile.bluetooth

class SequenceTracker {
    private var lastSeq: Long = -1L

    @Synchronized
    fun accept(seq: Long): Boolean {
        if (seq < 0L || seq <= lastSeq) return false
        lastSeq = seq
        return true
    }

    @Synchronized
    fun reset() {
        lastSeq = -1L
    }
}
