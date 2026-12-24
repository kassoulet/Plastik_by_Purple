// Quicksort of triangle numbers by depth.  Written out because the order of equal depths shows in the picture.
export function sortByDepth(depth, order, first, last) {
  for (;;) {
    let low = first, high = last;
    const pivot = depth[low + high >> 1];
    while (low < high) {
      while (depth[low] < pivot) low++;
      while (depth[high] > pivot) high--;
      if (low <= high) {
        [depth[low], depth[high]] = [depth[high], depth[low]];
        [order[low], order[high]] = [order[high], order[low]];
        low++; high--;
      }
    }
    if (high > first) sortByDepth(depth, order, first, high);
    if (low >= last) return;
    first = low;
  }
}
