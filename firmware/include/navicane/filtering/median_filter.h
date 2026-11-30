#ifndef NAVICANE_MEDIAN_FILTER_H
#define NAVICANE_MEDIAN_FILTER_H

#include <stdint.h>
#include <stddef.h>

namespace navicane {

/**
 * @brief Fixed-size Moving Median Filter (default N=3).
 * Rejects single-frame acoustic/optical spikes without introducing phase delay
 * to sustained obstacle hazards.
 */
template <size_t N = 3>
class MedianFilter {
public:
    MedianFilter() : count_(0), index_(0) {
        for (size_t i = 0; i < N; ++i) {
            buffer_[i] = 0.0f;
        }
    }

    void push(float sample) {
        buffer_[index_] = sample;
        index_ = (index_ + 1) % N;
        if (count_ < N) {
            count_++;
        }
    }

    void reset() {
        count_ = 0;
        index_ = 0;
        for (size_t i = 0; i < N; ++i) {
            buffer_[i] = 0.0f;
        }
    }

    bool isReady() const {
        return count_ > 0;
    }

    size_t count() const {
        return count_;
    }

    float value() const {
        if (count_ == 0) {
            return 0.0f;
        }
        float sorted[N];
        for (size_t i = 0; i < count_; ++i) {
            sorted[i] = buffer_[i];
        }
        // Simple insertion sort for small N (typically 3 or 5)
        for (size_t i = 1; i < count_; ++i) {
            float key = sorted[i];
            size_t j = i;
            while (j > 0 && sorted[j - 1] > key) {
                sorted[j] = sorted[j - 1];
                --j;
            }
            sorted[j] = key;
        }
        return sorted[count_ / 2];
    }

private:
    float buffer_[N];
    size_t count_;
    size_t index_;
};

} // namespace navicane

#endif // NAVICANE_MEDIAN_FILTER_H
